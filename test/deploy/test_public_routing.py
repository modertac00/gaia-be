import importlib
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'deploy'))
from routing import ROUTE, routing_labels, http_environment

class RoutingTests(unittest.TestCase):
    def setUp(self):
        self.cfg = dict(publicIngressEnabled=True, region='ap-south-1', cluster='moderta-production-cluster', service='moderta-production-gaia-api', container='gaia-api', port=3001)

    def test_default_deny_and_explicit_opt_out(self):
        for flag in ('', 'false'):
            with patch.dict(os.environ, PUBLIC_INGRESS_ENABLED=flag):
                self.assertEqual(routing_labels(self.cfg), {'traefik.enable': 'false'})

    def test_approved_route_contract(self):
        with patch.dict(os.environ, PUBLIC_INGRESS_ENABLED='true', SUPABASE_URL='https://example.supabase.co'):
            labels = routing_labels(self.cfg)
        self.assertEqual(labels, {
            'traefik.enable': 'true',
            'traefik.http.routers.gaia-api.rule': 'Host(`api.research.modertaintelligence.com`)',
            'traefik.http.routers.gaia-api.entrypoints': 'websecure',
            'traefik.http.routers.gaia-api.tls': 'true',
            'traefik.http.routers.gaia-api.tls.certresolver': 'letsencrypt',
            'traefik.http.routers.gaia-api.service': 'gaia-api',
            'traefik.http.routers.gaia-api.middlewares': 'security-headers@file,api-ratelimit@file',
            'traefik.http.services.gaia-api.loadbalancer.server.port': '3001',
            'traefik.http.services.gaia-api.loadbalancer.healthcheck.path': '/ready',
        })
        self.assertEqual(http_environment(), {'API_BASE_PATH': 'api', 'FRONTEND_URL': 'https://research.modertaintelligence.com'})

    def test_wrong_target_or_unapproved_route_is_blocked(self):
        with patch.dict(os.environ, PUBLIC_INGRESS_ENABLED='true', SUPABASE_URL='https://example.supabase.co'):
            for key, value in [('region','us-east-1'), ('cluster','other'), ('service','gaia-ai'), ('container','gaia-ai'), ('port',3000), ('publicIngressEnabled',False)]:
                with self.subTest(key=key), self.assertRaises(RuntimeError):
                    routing_labels(dict(self.cfg, **{key:value}))
        with patch.dict(os.environ, PUBLIC_INGRESS_ENABLED='yes'), self.assertRaises(RuntimeError):
            routing_labels(self.cfg)

    def test_real_container_contract_keeps_schema_private(self):
        raw = json.loads((ROOT / 'config/deployment-targets/production.json').read_text())
        env = {v[2:-1]: 'test-value' for v in raw.values() if isinstance(v,str) and v.startswith('${')}
        env.update(AWS_REGION='ap-south-1', AWS_ACCOUNT_ID='516900616370', ECS_CLUSTER_NAME=self.cfg['cluster'], ECS_SERVICE_NAME=self.cfg['service'], ECS_CONTAINER_NAME=self.cfg['container'], PUBLIC_INGRESS_ENABLED='true', SUPABASE_URL='https://example.supabase.co')
        with patch.dict(os.environ, env):
            import common
            importlib.reload(common)
            with patch.object(common, 'ghcr', return_value='ghcr'), patch.object(common, 'secret', return_value='jwt'):
                api = common.container('image', ['node','dist/main.js'], common.APP_USER, 'db', 'api')
                schema = common.container('image', ['node','script.js'], common.MIGRATOR_USER, 'db', 'schema')
            self.assertEqual(api['dockerLabels'], routing_labels(self.cfg))
            self.assertEqual(api['portMappings'], [{'containerPort':3001,'hostPort':0,'protocol':'tcp'}])
            self.assertIn({'name':'API_BASE_PATH','value':'api'}, api['environment'])
            self.assertIn({'name':'FRONTEND_URL','value':'https://research.modertaintelligence.com'}, api['environment'])
            self.assertNotIn('dockerLabels', schema)
            self.assertNotIn('portMappings', schema)
            self.assertNotIn('API_BASE_PATH', {x['name'] for x in schema['environment']})
            self.assertIn('/ready', api['healthCheck']['command'][1])

    def test_release_wires_protected_variable(self):
        s = (ROOT / '.github/workflows/deploy-production.yml').read_text()
        self.assertIn('PUBLIC_INGRESS_ENABLED: ${{ vars.PUBLIC_INGRESS_ENABLED }}', s)
        self.assertIn('environment: production', s)
        self.assertIn("inputs.confirmation == 'DEPLOY'", s)
