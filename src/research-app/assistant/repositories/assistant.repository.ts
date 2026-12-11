import { Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'
import { Op, type WhereOptions } from 'sequelize'
import type { CursorPosition } from '@/common/database/cursor-pagination'
import type { RepositoryOptions } from '@/common/database/repository-options'
import type {
  AssistantMessageData,
  AssistantMessageRecord,
  AssistantRepositoryPort,
  NewAssistantMessage,
} from '@/research-app/assistant/interfaces/assistant-repository.interface'
import { ResearchAssistantMessageModel } from '@/research-app/assistant/models/research-assistant-message.model'
import type { AssistantToolCallStatus } from '@moderta/api-contracts/gaia'

@Injectable()
export class AssistantRepository implements AssistantRepositoryPort {
  constructor(@InjectModel(ResearchAssistantMessageModel) private readonly model: typeof ResearchAssistantMessageModel) { }

  async addMany(messages: NewAssistantMessage[], options: RepositoryOptions): Promise<void> {
    const start = Date.now()
    const rows = messages.map((message, index) => ({ ...message, createdAt: new Date(start + index) }))
    await this.model.bulkCreate(rows, { transaction: options.transaction })
  }

  async findPage(researchId: string, page: { after: CursorPosition | null; limit: number }): Promise<AssistantMessageRecord[]> {
    const conditions: WhereOptions[] = [{ researchId }]

    if (page.after) {
      const { createdAt, id } = page.after
      conditions.push({ [Op.or]: [{ createdAt: { [Op.lt]: createdAt } }, { createdAt, id: { [Op.lt]: id } }] })
    }

    const rows = await this.model.findAll({
      where: { [Op.and]: conditions },
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC'],
      ],
      limit: page.limit + 1,
    })
    return rows.map((row) => this.toRecord(row))
  }

  async findToolCall(toolCallId: string, options: RepositoryOptions): Promise<AssistantMessageRecord | null> {
    const row = await this.model.findByPk(toolCallId, {
      transaction: options.transaction,
      lock: options.transaction ? options.transaction.LOCK.UPDATE : undefined,
    })
    return row ? this.toRecord(row) : null
  }

  async findToolCallRows(toolCallId: string, options: RepositoryOptions): Promise<AssistantMessageRecord[]> {
    const rows = await this.model.findAll({
      where: { toolCallId },
      order: [
        ['createdAt', 'ASC'],
        ['id', 'ASC'],
      ],
      transaction: options.transaction,
    })
    return rows.map((row) => this.toRecord(row))
  }

  async setStatus(toolCallId: string, status: AssistantToolCallStatus, options: RepositoryOptions): Promise<void> {
    await this.model.update({ status }, { where: { id: toolCallId }, transaction: options.transaction })
  }

  async setData(messageId: string, data: AssistantMessageData, options: RepositoryOptions): Promise<void> {
    await this.model.update({ data }, { where: { id: messageId }, transaction: options.transaction })
  }

  private toRecord(row: ResearchAssistantMessageModel): AssistantMessageRecord {
    return {
      id: row.id,
      researchId: row.researchId,
      role: row.role,
      type: row.type,
      text: row.text,
      toolId: row.toolId,
      toolCallId: row.toolCallId,
      status: row.status,
      data: row.data as AssistantMessageData | null,
      createdAt: row.createdAt,
    }
  }
}
