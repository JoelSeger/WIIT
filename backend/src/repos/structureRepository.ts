import type { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import type { Structure } from "../models/structure/structure";

export class StructureRepository extends CrudRepository<Structure> {
  constructor(knex: Knex) {
    super(knex, "structures");
  }

  async findById(id: number): Promise<Structure | undefined> {
    return this.qb().where({ id }).first();
  }

  async findByCode(code: string): Promise<Structure | undefined> {
    return this.qb().where({ code }).first();
  }
  /** Short list for menus: no description or metadata, sorted by name. */
  async findSummaries(structureType?: string, publicOnly = false): Promise<Array<Pick<Structure,
    "id" | "code" | "name" | "structureType" | "isPublished" | "version">>> {
    const q = this.qb()
      .select("id", "code", "name", "structureType", "isPublished", "version")
      .orderBy("name");
    if (structureType) q.where({ structureType });
    if (publicOnly) q.where({ isPublished: true });
    return q;
  }

  /** The structures of the menu ("Listas i navigatorn"), with their arkivbildare, sorted by name. */
  async findForNavigator(publicOnly = false): Promise<Array<Pick<Structure,
    "id" | "name" | "version" | "structureType" | "isPublished" | "archiveCreatorId">>> {
    const q = this.qb()
      .select("id", "name", "version", "structureType", "isPublished", "archiveCreatorId")
      .where({ isListedInNavigator: true })
      .orderBy("name");
    if (publicOnly) q.where({ isPublished: true });
    return q;
  }

  /** Every structure of these arkivbildare, of every type and version. */
  async findByCreators(creatorIds: number[]): Promise<Structure[]> {
    return this.qb().whereIn("archive_creator_id", creatorIds);
  }

  async setPublished(id: number, isPublished: boolean): Promise<void> {
    await this.qb().where({ id }).update({ isPublished });
  }
}
