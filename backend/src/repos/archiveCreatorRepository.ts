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

/** A structure of a creator, as much of it as the delete rule needs. */
export interface ArchiveCreatorOwnedStructure {
  id: number;
  name: string;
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

  /**
   * The arkivbildare directly under one parent (null = the top level): only id and name, for the
   * check that no two of them have the same name.
   */
  async findSiblings(parentId: number | null): Promise<Array<Pick<ArchiveCreator, "id" | "name">>> {
    const q = this.qb().select("id", "name");
    return parentId === null ? q.whereNull("parentId") : q.where({ parentId });
  }

  /** Short list for menus (choose a creator, choose "Ingår i arkivbildare"), by name. */
  async findSummaries(): Promise<ArchiveCreatorSummary[]> {
    return this.qb()
        .select("id", "name", "parentId", "creatorType", "startYear", "endYear", "isPublished")
        .orderBy("name");
  }
  /**
   * Klassificeringsstrukturer: ALL structures of this creator, of every type (also arkivscheman), one
   * below the other, by name.
   * Used by the delete rule (F1.5.3): a creator
   * with a structure cannot be deleted. Only the creator's own structures, not those of the creators
   * below it.
   */
  async findClassificationStructures(archiveCreatorId: number): Promise<ArchiveCreatorStructureRow[]> {
    return this.qb("structures")
        .where({ archiveCreatorId })
        .select("id", "name", "version", "structureType")
        .orderBy("name", "asc");
  }
}
