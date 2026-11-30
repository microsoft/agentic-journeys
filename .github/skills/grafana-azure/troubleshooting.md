# Grafana Azure Troubleshooting

## Common Issues

### `azd up` fails with `no matching manifest for windows`

**Symptoms:** `azd up` fails while it pulls the Grafana image on a Windows host

**Cause:** `azure.yaml` declares Grafana as a service with `image:`, so azd pulls the image through local Docker, which is running Windows containers.

**Solution:** Remove the `services:` block from `azure.yaml`, then rerun `azd up`. The image is already set in Bicep, so azd has nothing to package and Docker isn't needed.

### Container Won't Start

**Symptoms:** Container app shows "Failed" or keeps restarting

**Solutions:**
1. Check logs with `az containerapp logs show --name <container-app-name> --resource-group <resource-group> --follow`.
2. Verify health probes aren't too aggressive
3. Increase startup probe failure threshold

### 502 Bad Gateway

**Symptoms:** HTTPS URL returns 502

**Causes:**
- Container still starting (scale from zero)
- Health probe failures
- Resource limits hit

**Solutions:**
1. Wait 30-60 seconds for cold start
2. Check container logs for errors
3. Increase CPU/memory if needed

### Login Fails

**Symptoms:** Can't login with admin credentials

**Causes:**
- Password not set correctly
- The generated value wasn't passed as one process argument

**Solutions:**
1. Inspect only environment-variable names and secret references. Don't print the password value.
2. Generate a cryptographically secure password and pass it through an argument array or environment binding, not a shell-interpolated command string.
3. Redeploy with the pinned value.

### Dashboards Lost After Restart

**Symptoms:** Dashboards disappear when container restarts

**Cause:** SQLite database stored in ephemeral container storage

**Solutions:**
1. Add Azure Files volume mount for `/var/lib/grafana`
2. Use PostgreSQL database backend
3. Export dashboards as JSON and use provisioning

### Slow Cold Start

**Symptoms:** First request after idle takes 30+ seconds

**Cause:** Scale to zero, container needs to start

**Solutions:**
1. Set `minReplicas: 1` to keep one instance running
2. Accept cold start for cost savings
3. Use warmup requests via Azure Front Door

## Health Check Failures

### Startup Probe Timeout

**Default AVM-compatible config allows 5 minutes for startup (10 failures × 30s interval)**

If still failing:
1. With the AVM module, keep `failureThreshold` at its maximum of 10 and increase `periodSeconds` to extend the startup window.
2. Check if image pull is slow
3. Verify network connectivity

### Readiness Probe Failing

Run `node .github/scripts/verify-grafana.mjs`; it requires HTTP 200 and `database: "ok"` from `/api/health`.

Should return:
```json
{"database": "ok", "version": "x.x.x", "commit": "..."}
```

## Resource Limits

### Out of Memory

**Symptoms:** Container killed with OOMKilled

**Solution:** Increase memory allocation in Bicep:
```bicep
resources: {
  cpu: json('0.5')
  memory: '2Gi'  // Increase from 1Gi
}
```

## Networking

### Can't Connect to Data Sources

**Symptoms:** Grafana can't reach Prometheus/InfluxDB

**Solutions:**
1. Ensure data sources are in same VNet or publicly accessible
2. For Azure services, use private endpoints
3. Check NSG rules

## Azure CLI Commands

```text
# List container apps
az containerapp list -g <resource-group> -o table

# Get logs
az containerapp logs show --name <app> -g <rg> --tail 100

# Check revisions
az containerapp revision list --name <app> -g <rg> -o table

# Force restart
az containerapp revision restart --name <app> -g <rg> --revision <revision>

# Check environment
az containerapp env show --name <env> -g <rg>
```

---

## Key Learnings Summary

1. **Grafana starts fast** - 15-30 seconds typical, unlike n8n's 60+ seconds
2. **Use /api/health for probes** - Returns JSON with database status
3. **SQLite is ephemeral** - Dashboards lost on restart without persistent storage
4. **Scale-to-zero cold start** - First request takes 30-60s, this is normal
5. **Keep strong passwords intact** - Pass generated values through argument arrays or environment bindings rather than weakening them for shell quoting
6. **Azure CLI over azd for Grafana** - azd has `--no-prompt` bugs with secure params
7. **Resource group deletion is slow** - Container Apps environments take 3-5 minutes
8. **PostgreSQL is optional** - SQLite works for dev; use PostgreSQL for production
