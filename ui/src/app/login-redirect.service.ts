import { Injectable } from '@angular/core';
import { AppConfigService } from './app-config.service';

/** Same codes admin-ui treats as "send the browser to Keycloak", plus the cookie-missing codes from the auth-code proxy. */
const AUTH_ERROR_CODES = ['KER-ATH-007', 'KER-ATH-006', 'KER-ATH-401', 'KER-ACP-001', 'KER-ACP-002'];

export function isAuthError(
  body: { errors?: { errorCode?: string; message?: string }[] } | null | undefined
): boolean {
  const err = body?.errors?.[0];
  if (!err) {
    return false;
  }
  // Proxy swaps fields: errorCode = "Token is not present in cookies", message = "KER-ACP-002".
  const fields = [err.errorCode, err.message].filter((v): v is string => !!v);
  return fields.some((v) => AUTH_ERROR_CODES.includes(v) || AUTH_ERROR_CODES.some((c) => v.includes(c)));
}

/**
 * Keycloak login on this service: set a UUID `state` cookie, then navigate to
 * `{baseUrl}{login}` + btoa(returnUrl) + `?state=` + uuid.
 */
@Injectable({ providedIn: 'root' })
export class LoginRedirectService {
  private sent = false;

  constructor(private appConfig: AppConfigService) {}

  redirect(url: string): boolean {
    if (this.sent) {
      return true;
    }
    const cfg = this.appConfig.getConfig();
    const baseUrl = cfg.baseUrl ?? '';
    const login = cfg.login ?? 'auditmanager/login/';
    if (!/^https?:\/\//i.test(baseUrl)) {
      return false;
    }
    this.sent = true;
    const stateParam = crypto.randomUUID();
    document.cookie = `state=${stateParam}; path=/`;
    window.location.href = `${baseUrl}${login}` + btoa(url) + '?state=' + stateParam;
    return true;
  }

  logout(url: string): void {
    const cfg = this.appConfig.getConfig();
    const baseUrl = cfg.baseUrl ?? '';
    const logout = cfg.logout ?? 'auditmanager/logout/user';
    window.location.href = `${baseUrl}${logout}?redirecturi=` + btoa(url);
  }
}
