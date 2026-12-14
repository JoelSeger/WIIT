import type { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import { ArchiveCreator } from "../models/archive/archiveCreator";

export type ArchiveCreatorSummary =
    Pick<ArchiveCreator, "id" | "name" | "parentId" | "creatorType" | "startYear" | "endYear" | "isPublished">;

/** One row of the Klassificeringsstrukturer tab. */
export interface ArchiveCreatorStructureRow {
  id: number;
  name: string;
  version: string | null;
  /** klassificering, arkivschema … (structure_types.code) */
  structureType: string;
}

export class ArchiveCreatorRepository
    extends CrudRepository<ArchiveCreator> {

  constructor(knex: Knex) {
    super(knex, "archive_creators");
  }

  async findById(id: number): Promise<ArchiveCreator | undefined> {
    return this.qb().where({ id }).first();
  }

  async findByExternalId(externalId: string): Promise<ArchiveCreator | undefined> {
    return this.qb().where({ externalId }).first();
  }

  /** Ingående arkivbildare: the creators directly below this one, by name. */
  async findChildren(parentId: number): Promise<ArchiveCreator[]> {
    return this.qb().where({ parentId }).orderBy("name");
  }

  /** Short list for menus (choose a creator, choose "Ingår i arkivbildare"), by name. */
  async findSummaries(): Promise<ArchiveCreatorSummary[]> {
    return this.qb()
        .select("id", "name", "parentId", "creatorType", "startYear", "endYear", "isPublished")
        .orderBy("name");
  }

  /**
   * Klassificeringsstrukturer: ALL structures of this creator, of every type (also arkivscheman), one
   * below the other, by name. They are found through the creator's archives
   * (archives -> archive_structures -> structures). Förvaring has no creator and is not found here.
   * Only the creator's own structures: those of the creators below it (parent_id) are not included.
   */
  async findClassificationStructures(archiveCreatorId: number): Promise<ArchiveCreatorStructureRow[]> {
    return this.qb("archives as a")
        .join("archive_structures as l", "l.archive_id", "a.id")
        .join("structures as s", "s.id", "l.structure_id")
        .where("a.archive_creator_id", archiveCreatorId)
        .distinct("s.id as id", "s.name as name", "s.version as version", "s.structure_type as structureType")
        .orderBy("s.name", "asc");
  }
}
