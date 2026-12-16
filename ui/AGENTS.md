# ui/

```
.
├── src/app/              app.component · app-config init · Keycloak login redirect
├── src/assets/           config.json (cluster Keycloak) · config.local.json (ng serve WireMock) · logos
├── proxy.conf.json       /v1/auditmanager → :8081 · /v1/authmanager → :8082 · /v1/admin → :8098
├── default.conf          nginx /audit-manager-ui · :8080
├── Dockerfile
└── run-local.bat|sh      init|start|stop
```

CI: kattu `NODE_VERSION: '20'` · `ng-build.cjs` drops `--prod`
local: http://127.0.0.1:4200 · `config.local.json` POSTs WireMock `:8082` clientidsecretkey (committed 10y JWT)
cluster: `helm/auditmanager-ui` · prefix `/audit-manager-ui` · Keycloak via `https://api-internal…/v1/admin/login/{btoa(return)}?state=` (same as admin-ui)
colors: teal `#0b6a82` · pink `#ff4081` / `#fd518c`
