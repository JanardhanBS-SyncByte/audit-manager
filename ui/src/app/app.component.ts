import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin, Subscription } from 'rxjs';
import { AppConfigService } from './app-config.service';
import { LoginRedirectService } from './login-redirect.service';

interface CountItem {
  name: string;
  count: number;
}

interface AuditEvent {
  logId: string;
  logDtimes: string | number[];
  actionDtimes?: string | number[];
  eventId: string;
  eventName: string;
  eventType: string;
  applicationId: string;
  applicationName: string;
  moduleId?: string;
  moduleName: string;
  sessionUserId: string;
  sessionUserName?: string;
  description: string;
  hostName: string;
  hostIp?: string;
  refId?: string;
  refIdType?: string;
  createdBy: string;
}

interface Wrapper<T> {
  response?: T;
  errors?: { message?: string }[];
}

interface ValidateUser {
  name?: string;
  userId?: string;
  token?: string;
}

interface ValidateBody {
  response?: ValidateUser | string;
  errors?: { errorCode?: string; message?: string }[];
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit, OnDestroy {
  readonly appVersion = '1.4.1';
  apiBase = '/v1/auditmanager';
  from = '';
  to = '';
  eventType = '';
  applicationId = '';
  q = '';
  userName = '';
  authenticated = false;
  authReady = false;
  refreshSec = 0;
  total = 0;
  tableTotal = 0;
  page = 0;
  size = 50;
  readonly pageSizes = [10, 25, 50, 100, 200];
  byEventType: CountItem[] = [];
  byApplication: CountItem[] = [];
  byHour: CountItem[] = [];
  byModule: CountItem[] = [];
  byEventName: CountItem[] = [];
  events: AuditEvent[] = [];
  selected: AuditEvent | null = null;
  selectedApp: CountItem | null = null;
  readonly appColors = ['#0b6a82', '#ff4081', '#2e9e8f', '#fd518c', '#5c6bc0', '#ffa726', '#26c6da', '#8d6e63'];
  loading = false;
  error = '';
  lastRefresh = '';
  tip = '';
  tipX = 0;
  tipY = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private queryTimer: ReturnType<typeof setTimeout> | null = null;
  private sub?: Subscription;

  constructor(
    private http: HttpClient,
    private appConfig: AppConfigService,
    private loginRedirect: LoginRedirectService
  ) {}

  ngOnInit(): void {
    const cfg = this.appConfig.getConfig();
    this.apiBase = this.appConfig.auditApiBase();
    if (cfg.localLogin) {
      this.loginLocal();
      return;
    }
    if (new URLSearchParams(window.location.search).get('error')) {
      this.error = 'Keycloak login was cancelled or failed.';
      this.authReady = true;
      return;
    }
    if (this.loginRedirect.isLoggingOut()) {
      this.authenticated = false;
      this.authReady = false;
      this.login();
      return;
    }
    const validate = this.appConfig.apiUrl(cfg.validateToken ?? 'auditmanager/authorize/admin/validateToken');
    this.http.get<ValidateBody>(validate).subscribe({
      next: (body) => {
        const user = body.response;
        if (user && typeof user !== 'string') {
          this.loginRedirect.clearLogoutFlag();
          this.userName = user.name || jwtName(user.token) || user.userId || '';
          this.authenticated = true;
          this.authReady = true;
          this.setRange(24);
          return;
        }
        if (typeof user === 'string' && user) {
          this.loginRedirect.clearLogoutFlag();
          this.authenticated = true;
          this.authReady = true;
          this.setRange(24);
          return;
        }
        if (!this.loginRedirect.openedLogin()) {
          this.authReady = true;
          this.error = 'Keycloak login is not configured. Set BASE_URL / baseUrl to the internal API host.';
        }
      },
      error: (err) => {
        const status = err?.status ?? 0;
        if (!status || status === 400) {
          this.authReady = true;
          this.error = !status
            ? 'Cannot reach the sign-in service.'
            : err.error?.errors?.[0]?.message || err.error?.message || err.message || 'Sign-in failed.';
          return;
        }
        if (!this.loginRedirect.openedLogin()) {
          this.authReady = true;
          this.error = 'Keycloak login is not configured. Set BASE_URL / baseUrl to the internal API host.';
        }
      }
    });
  }

  login(): void {
    if (this.appConfig.getConfig().localLogin) {
      this.loginLocal();
      return;
    }
    this.loginRedirect.clearLogoutFlag();
    const home = this.uiHome();
    if (!this.loginRedirect.redirect(home)) {
      this.authReady = true;
      this.error = 'Keycloak login is not configured. Set BASE_URL / baseUrl to the internal API host.';
    }
  }

  logout(): void {
    this.hideTip();
    if (this.appConfig.getConfig().localLogin) {
      document.cookie = 'Authorization=; path=/; max-age=0';
      this.authenticated = false;
      this.userName = '';
      this.authReady = true;
      this.error = '';
      return;
    }
    this.authenticated = false;
    this.userName = '';
    this.authReady = false;
    this.loginRedirect.logout(this.uiHome());
  }

  /** Canonical UI URL listed in `auth.allowed.urls` (no query/hash). */
  private uiHome(): string {
    const path = this.appConfig.getConfig().adminUrl || '/audit-manager-ui/';
    return `${window.location.origin}${path.startsWith('/') ? path : `/${path}`}`;
  }

  private loginLocal(): void {
    const cfg = this.appConfig.getConfig();
    const url = cfg.tokenUrl ?? '/v1/authmanager/authenticate/clientidsecretkey';
    this.error = '';
    this.authReady = false;
    this.http
      .post<{ response?: { token?: string }; errors?: { message?: string }[] }>(url, {
        id: 'io.mosip.kernel.authmanager',
        version: 'v1.0',
        requesttime: new Date().toISOString(),
        metadata: {},
        request: {
          clientId: cfg.clientId ?? 'mosip-audit-client',
          secretKey: cfg.secretKey ?? 'local-secret',
          appId: cfg.appId ?? 'audit'
        }
      })
      .subscribe({
        next: (body) => {
          const token = body.response?.token;
          if (!token) {
            this.authReady = true;
            this.error = body.errors?.[0]?.message || 'WireMock did not return a token.';
            return;
          }
          document.cookie = `Authorization=${token}; path=/`;
          this.userName = jwtName(token) || 'audit-local';
          this.authenticated = true;
          this.authReady = true;
          this.setRange(24);
        },
        error: () => {
          this.authReady = true;
          this.authenticated = false;
          this.error = 'Local token is unavailable. From kernel/local-dev-setup run run-local-stack up (WireMock :8082).';
        }
      });
  }

  get apiDocsUrl(): string {
    return `${this.apiBase}/swagger-ui/index.html`;
  }

  ngOnDestroy(): void {
    this.clearTimer();
    this.clearQueryTimer();
    this.sub?.unsubscribe();
  }

  setRange(hours: number): void {
    const now = new Date(Date.now() + 60 * 1000);
    this.to = this.toLocalInput(now);
    this.from = this.toLocalInput(new Date(now.getTime() - hours * 60 * 60 * 1000));
    this.page = 0;
    this.refresh();
  }

  apply(): void {
    this.page = 0;
    this.refresh();
  }

  resetFilters(): void {
    this.eventType = '';
    this.applicationId = '';
    this.q = '';
    this.selectedApp = null;
    this.page = 0;
    this.refresh();
  }

  onQueryInput(): void {
    this.clearQueryTimer();
    this.queryTimer = setTimeout(() => this.applyQuery(), 400);
  }

  applyQuery(): void {
    this.clearQueryTimer();
    this.page = 0;
    this.refresh();
  }

  onSizeChange(): void {
    this.page = 0;
    this.refresh();
  }

  selectEvent(event: AuditEvent): void {
    this.selected = event;
    setTimeout(() => document.getElementById('event-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  display(value: string | undefined | null): string {
    return value == null || String(value).trim() === '' ? '—' : String(value);
  }

  /**
   * MOSIP callers (regproc, batch, adapters) POST {@code sessionUserId=UnknownSessionId}
   * when there is no HTTP user. Prefer name, then a real id, then {@code cr_by}.
   */
  userLabel(event: AuditEvent): string {
    const name = event.sessionUserName?.trim();
    if (name) {
      return name;
    }
    const session = event.sessionUserId?.trim();
    if (session && !isUnknownSession(session)) {
      return session;
    }
    const created = event.createdBy?.trim();
    if (created && !isUnknownSession(created)) {
      return created;
    }
    return '—';
  }

  filterType(name: string): void {
    this.eventType = name === 'unknown' ? '' : name;
    this.page = 0;
    this.refresh();
  }

  filterApp(name: string): void {
    this.applicationId = name === 'unknown' ? '' : name;
    this.selectedApp = this.byApplication.find((item) => item.name === name) ?? { name, count: 0 };
    this.page = 0;
    this.refresh();
    setTimeout(() => document.getElementById('app-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  onRefreshChange(): void {
    this.clearTimer();
    if (this.refreshSec > 0) {
      this.timer = setInterval(() => this.refresh(), this.refreshSec * 1000);
    }
  }

  prevPage(): void {
    if (this.page > 0) {
      this.page -= 1;
      this.refresh();
    }
  }

  nextPage(): void {
    if ((this.page + 1) * this.size < this.tableTotal) {
      this.page += 1;
      this.refresh();
    }
  }

  refresh(): void {
    this.loading = true;
    this.error = '';
    const from = this.toIso(this.from, 'from');
    const to = this.toIso(this.to, 'to');
    const statsUrl = `${this.apiBase}/audits/stats?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    let searchUrl = `${this.apiBase}/audits/search?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&page=${this.page}&size=${this.size}`;
    if (this.eventType.trim()) {
      searchUrl += `&eventType=${encodeURIComponent(this.eventType.trim())}`;
    }
    if (this.applicationId.trim()) {
      searchUrl += `&applicationId=${encodeURIComponent(this.applicationId.trim())}`;
    }
    if (this.q.trim()) {
      searchUrl += `&q=${encodeURIComponent(this.q.trim())}`;
    }
    this.sub?.unsubscribe();
    this.sub = forkJoin({
      stats: this.http.get<
        Wrapper<{
          total: number;
          byEventType: CountItem[];
          byApplication: CountItem[];
          byHour: CountItem[];
          byModule: CountItem[];
          byEventName: CountItem[];
        }>
      >(statsUrl),
      search: this.http.get<Wrapper<{ total: number; events: AuditEvent[] }>>(searchUrl)
    }).subscribe({
      next: ({ stats, search }) => {
        this.total = stats.response?.total ?? 0;
        this.byEventType = stats.response?.byEventType ?? [];
        this.byApplication = stats.response?.byApplication ?? [];
        this.byHour = stats.response?.byHour ?? [];
        this.byModule = stats.response?.byModule ?? [];
        this.byEventName = stats.response?.byEventName ?? [];
        this.events = search.response?.events ?? [];
        this.tableTotal = search.response?.total ?? this.events.length;
        if (this.applicationId) {
          this.selectedApp =
            this.byApplication.find((item) => item.name === this.applicationId) ??
            this.selectedApp ??
            { name: this.applicationId, count: this.tableTotal };
        }
        this.lastRefresh = new Date().toLocaleTimeString();
        this.loading = false;
      },
      error: (err) => {
        this.error =
          err.error?.errors?.[0]?.message ||
          err.error?.message ||
          err.message ||
          'Failed to load audits. Start the service on :8081.';
        this.loading = false;
      }
    });
  }

  maxCount(items: CountItem[]): number {
    return items.reduce((m, i) => Math.max(m, i.count), 1);
  }

  barWidth(count: number, items: CountItem[]): string {
    return `${Math.max(4, (count / this.maxCount(items)) * 100)}%`;
  }

  appColor(index: number): string {
    return this.appColors[index % this.appColors.length];
  }

  appShare(count: number): string {
    return this.shareOf(count, this.byApplication);
  }

  typeShare(count: number): string {
    return this.shareOf(count, this.byEventType);
  }

  shareOf(count: number, items: CountItem[]): string {
    const sum = items.reduce((s, i) => s + i.count, 0);
    return sum ? `${Math.round((count / sum) * 100)}%` : '0%';
  }

  appTypes(): CountItem[] {
    const map = new Map<string, number>();
    for (const event of this.events) {
      const key = event.eventType || 'unknown';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return [...map.entries()].map(([name, count]) => ({ name, count }));
  }

  appColumns(): {
    item: CountItem;
    x: number;
    y: number;
    w: number;
    h: number;
    color: string;
    labelX: number;
    label: string;
    showLabel: boolean;
    hitH: number;
  }[] {
    const items = this.byApplication;
    const w = 800;
    const showLabel = items.length <= 8;
    const h = showLabel ? 268 : 220;
    const padL = 28;
    const padB = showLabel ? 88 : 28;
    const padT = 28;
    const n = Math.max(items.length, 1);
    const gap = n > 10 ? 6 : n > 6 ? 10 : 16;
    const barW = Math.min(56, Math.max(14, (w - padL - 16 - gap * (n - 1)) / n));
    const max = this.maxCount(items);
    const plotH = h - padT - padB;
    return items.map((item, i) => {
      const bh = Math.max(4, (item.count / max) * plotH);
      const x = padL + i * (barW + gap);
      return {
        item,
        x,
        y: padT + plotH - bh,
        w: barW,
        h: bh,
        color: this.appColor(i),
        labelX: x + barW / 2,
        label: this.shortLabel(item.name, n),
        showLabel,
        hitH: plotH + padB
      };
    });
  }

  shortLabel(name: string, barCount: number): string {
    const max = barCount > 8 ? 6 : barCount > 5 ? 8 : 12;
    return name.length > max ? `${name.slice(0, max)}…` : name;
  }

  showTip(ev: MouseEvent, text: string): void {
    this.tip = text;
    this.placeTip(ev);
  }

  moveTip(ev: MouseEvent): void {
    if (this.tip) {
      this.placeTip(ev);
    }
  }

  hideTip(): void {
    this.tip = '';
  }

  tipText(item: CountItem): string {
    return `${item.name} · ${item.count}`;
  }

  private placeTip(ev: MouseEvent): void {
    const pad = 14;
    this.tipX = Math.min(ev.clientX + pad, window.innerWidth - 300);
    this.tipY = Math.min(ev.clientY + pad, window.innerHeight - 56);
    if (this.tipX < 8) {
      this.tipX = 8;
    }
  }

  typeDonut(): { d: string; color: string; item: CountItem }[] {
    return this.donutSlices(this.byEventType);
  }

  donutSlices(items: CountItem[]): { d: string; color: string; item: CountItem }[] {
    const cx = 110;
    const cy = 110;
    const r = 78;
    const r0 = 44;
    const sum = items.reduce((s, i) => s + i.count, 0) || 1;
    if (items.length === 1) {
      return [
        {
          item: items[0],
          color: this.appColor(0),
          d: `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx} ${cy + r} A ${r} ${r} 0 1 1 ${cx} ${cy - r} M ${cx} ${cy - r0} A ${r0} ${r0} 0 1 0 ${cx} ${cy + r0} A ${r0} ${r0} 0 1 0 ${cx} ${cy - r0}`
        }
      ];
    }
    let angle = -Math.PI / 2;
    const polar = (rad: number, a: number) => ({ x: cx + rad * Math.cos(a), y: cy + rad * Math.sin(a) });
    return items.map((item, i) => {
      const sweep = (item.count / sum) * Math.PI * 2;
      const a1 = angle;
      const a2 = angle + sweep;
      angle = a2;
      const p1 = polar(r, a1);
      const p2 = polar(r, a2);
      const p3 = polar(r0, a2);
      const p4 = polar(r0, a1);
      const large = sweep > Math.PI ? 1 : 0;
      return {
        item,
        color: this.appColor(i),
        d: `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${large} 1 ${p2.x} ${p2.y} L ${p3.x} ${p3.y} A ${r0} ${r0} 0 ${large} 0 ${p4.x} ${p4.y} Z`
      };
    });
  }

  chartPath(): string {
    const items = this.byHour;
    if (!items.length) {
      return '';
    }
    const w = 800;
    const h = 160;
    const pad = 12;
    const max = this.maxCount(items);
    const step = (w - pad * 2) / Math.max(items.length - 1, 1);
    let d = `M ${pad} ${h - pad}`;
    items.forEach((item, i) => {
      const x = pad + i * step;
      const y = h - pad - (item.count / max) * (h - pad * 2);
      d += ` L ${x} ${y}`;
    });
    const lastX = pad + (items.length - 1) * step;
    d += ` L ${lastX} ${h - pad} Z`;
    return d;
  }

  chartLine(): string {
    const items = this.byHour;
    if (!items.length) {
      return '';
    }
    const w = 800;
    const h = 160;
    const pad = 12;
    const max = this.maxCount(items);
    const step = (w - pad * 2) / Math.max(items.length - 1, 1);
    return items
      .map((item, i) => {
        const x = pad + i * step;
        const y = h - pad - (item.count / max) * (h - pad * 2);
        return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
      })
      .join(' ');
  }

  formatTime(value: string | number[] | undefined): string {
    if (!value) {
      return '';
    }
    if (Array.isArray(value)) {
      const [y, m, d, h = 0, min = 0, s = 0] = value;
      const pad = (n: number) => n.toString().padStart(2, '0');
      return `${y}-${pad(m)}-${pad(d)} ${pad(h)}:${pad(min)}:${pad(s)}`;
    }
    return value.replace('T', ' ').slice(0, 19);
  }

  hourLabel(name: string): string {
    return name.length > 13 ? name.slice(11, 16) : name;
  }

  private toLocalInput(d: Date): string {
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  private toIso(local: string, bound: 'from' | 'to'): string {
    if (local.length === 16) {
      return bound === 'to' ? `${local}:59` : `${local}:00`;
    }
    return local;
  }

  private clearTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private clearQueryTimer(): void {
    if (this.queryTimer) {
      clearTimeout(this.queryTimer);
      this.queryTimer = null;
    }
  }
}

function isUnknownSession(value: string): boolean {
  const v = value.trim().toLowerCase();
  return v === 'unknownsessionid' || v === 'unknown';
}

function jwtName(token: string | undefined): string {
  if (!token) {
    return '';
  }
  try {
    const part = token.split('.')[1];
    if (!part) {
      return '';
    }
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const claims = JSON.parse(json) as { name?: string };
    return claims.name ?? '';
  } catch {
    return '';
  }
}
