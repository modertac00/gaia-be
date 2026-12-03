require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Controller, Get, Post, Module } = require('@nestjs/common')
const { NestFactory } = require('@nestjs/core')
const { configureHttp } = require('../../dist/http-config')

const origin = 'https://research.modertaintelligence.com'
const env = { NODE_ENV: 'production', API_BASE_PATH: 'api', CORS_ALLOWED_ORIGINS: origin }
class Probes {
  health() { return { status: 'ok' } }
  ready() { return { status: 'ready' } }
  login() { return { test: true } }
}
Controller()(Probes)
for (const [method, route, verb] of [['health','health',Get], ['ready','ready',Get], ['login','auth/login',Post]]) {
  verb(route)(Probes.prototype, method, Object.getOwnPropertyDescriptor(Probes.prototype, method))
}
class FixtureModule {}
Module({ controllers: [Probes] })(FixtureModule)

test('public API prefix, root ECS probes, exact CORS preflight, and origin rejection', async () => {
  const app = await NestFactory.create(FixtureModule, { logger: false })
  try {
    configureHttp(app, env)
    await app.listen(0, '127.0.0.1')
    const base = await app.getUrl()
    for (const path of ['/health','/ready']) assert.equal((await fetch(base + path)).status, 200)
    assert.equal((await fetch(base + '/auth/login', { method:'POST' })).status, 404)
    const response = await fetch(base + '/api/auth/login', { method:'POST', headers:{ Origin: origin } })
    assert.equal(response.status, 201)
    assert.equal(response.headers.get('access-control-allow-origin'), origin)
    assert.equal(response.headers.get('access-control-allow-credentials'), null)
    const preflight = await fetch(base + '/api/auth/login', { method:'OPTIONS', headers:{ Origin:origin, 'Access-Control-Request-Method':'POST', 'Access-Control-Request-Headers':'authorization,content-type,idempotency-key' } })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin)
    assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/i)
    assert.match(preflight.headers.get('access-control-allow-headers'), /Idempotency-Key/i)
    for (const bad of ['https://research.modertaintelligence.com.evil.example','https://evil.example','null']) {
      const denied = await fetch(base + '/api/auth/login', { method:'POST', headers:{ Origin:bad } })
      assert.equal(denied.headers.get('access-control-allow-origin'), null)
    }
    const direct = await fetch(base + '/api/auth/login', { method:'POST' })
    assert.equal(direct.status, 201)
  } finally { await app.close() }
})

test('production rejects empty or unsafe CORS configuration', () => {
  const fake = { setGlobalPrefix() {}, enableCors() { throw Error('CORS must not be enabled') } }
  for (const invalid of ['', '*', 'http://localhost:5173', origin + '/path']) {
    assert.throws(() => configureHttp(fake, { ...env, CORS_ALLOWED_ORIGINS: invalid }), /origin|URL|CORS_ALLOWED_ORIGINS/)
  }
  assert.throws(() => configureHttp(fake, { ...env, API_BASE_PATH: '' }), /API_BASE_PATH/)
})
