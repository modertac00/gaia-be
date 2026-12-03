"""Gaia-only public route; schema tasks are never exposed. No AWS mutations here."""
import json
import os
from pathlib import Path

ROUTE = json.loads((Path(__file__).resolve().parents[1] / 'config/routing/production.json').read_text())

def routing_labels(cfg):
    enabled = os.getenv('PUBLIC_INGRESS_ENABLED', '').strip() or 'false'
    if enabled not in ('true', 'false'):
        raise RuntimeError('GAIA_BLOCKED: PUBLIC_INGRESS_ENABLED must be true or false')
    if enabled == 'false':
        return {'traefik.enable': 'false'}
    if cfg.get('publicIngressEnabled') is not True or ROUTE['publicRoutingEnabled'] is not True:
        raise RuntimeError('GAIA_BLOCKED: public routing not approved')
    for key, expected in {'region':'ap-south-1', 'cluster':ROUTE['cluster'], 'service':ROUTE['ecsServiceName'], 'container':ROUTE['containerName'], 'port':ROUTE['containerPort']}.items():
        if cfg.get(key) != expected:
            raise RuntimeError('GAIA_BLOCKED: public route target mismatch: ' + key)
    n = ROUTE['routerId']
    return {
        'traefik.enable': 'true',
        f'traefik.http.routers.{n}.rule': f"Host(`{ROUTE['domain']}`)",
        f'traefik.http.routers.{n}.entrypoints': 'websecure',
        f'traefik.http.routers.{n}.tls': 'true',
        f'traefik.http.routers.{n}.tls.certresolver': 'letsencrypt',
        f'traefik.http.routers.{n}.service': n,
        f'traefik.http.routers.{n}.middlewares': ','.join(ROUTE['middleware']),
        f'traefik.http.services.{n}.loadbalancer.server.port': str(ROUTE['containerPort']),
        f'traefik.http.services.{n}.loadbalancer.healthcheck.path': ROUTE['healthCheckPath'],
    }

def http_environment():
    return {'API_BASE_PATH': ROUTE['apiBasePath'],
            'CORS_ALLOWED_ORIGINS': ','.join(ROUTE['corsAllowedOrigins'])}
