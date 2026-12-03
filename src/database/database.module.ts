import { TRANSACTION_RUNNER } from '@/common/database/transaction-runner'
import { SequelizeTransactionRunner } from '@/database/sequelize-transaction-runner'
import { Global, Logger, Module } from '@nestjs/common'
import { type ConfigType } from '@nestjs/config'
import { SequelizeModule } from '@nestjs/sequelize'
import { Pool } from 'pg'
import { appConfig, databaseConfig } from '@/config'
import { DATABASE_POOL } from '@/database/database.tokens'

const logger = new Logger('Sequelize')

@Global()
@Module({
  imports: [
    SequelizeModule.forRootAsync({
      inject: [databaseConfig.KEY, appConfig.KEY],
      useFactory: (db: ConfigType<typeof databaseConfig>, app: ConfigType<typeof appConfig>) => ({
        dialect: db.dialect,
        host: db.host,
        port: db.port,
        username: db.username,
        password: db.password,
        database: db.database,
        autoLoadModels: true,
        synchronize: true, // schema changes only via migrations in prod(npm run db:migrate:up)
        pool: { max: 10, acquire: 30_000 },
        dialectOptions: { idle_in_transaction_session_timeout: 30_000, lock_timeout: 15_000 },
        logging: app.isDevelopment ? (sql: string) => logger.debug(sql) : false,
      }),
    }),
  ],
  providers: [
    { provide: TRANSACTION_RUNNER, useClass: SequelizeTransactionRunner },
    {
      // Raw pg pool used by the messaging outbox (advisory locks / FOR UPDATE), separate from Sequelize's pool.
      provide: DATABASE_POOL,
      inject: [databaseConfig.KEY],
      useFactory: (db: ConfigType<typeof databaseConfig>) =>
        new Pool({
          host: db.host,
          port: db.port,
          user: db.username,
          password: db.password,
          database: db.database,
          max: 5,
          connectionTimeoutMillis: 10_000,
          statement_timeout: 30_000,
        }),
    },
  ],
  exports: [TRANSACTION_RUNNER, DATABASE_POOL],
})
export class DatabaseModule { }
