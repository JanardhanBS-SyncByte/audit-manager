# helm/auditmanager-ui/

```
.
├── Chart.yaml
├── values.yaml          springServicePort 8080
└── templates/           deployment service virtualservice configmap extra-list
```

image `audit-manager-ui` · nginx `:8080` · prefix `/audit-manager-ui/`
ConfigMap → `assets/config.json` (`baseUrl` · `login` · `logout` · `validateToken` · `BASE_URL` · `AUDIT_URL`) + nginx `default.conf`
admin-service `auth.allowed.urls` must include `https://<audit-ui-host>/audit-manager-ui/`
edit `values.yaml` + templates · no `run-local`
