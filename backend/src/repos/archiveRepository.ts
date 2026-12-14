
import type { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import { Archive } from "../models/archive/archive";

export class ArchiveRepository extends CrudRepository<Archive> {
  constructor(knex: Knex) {
    super(knex, "archives");
  }

  async findById(id: number): Promise<Archive | undefined> {
    return this.qb().where({ id }).first();
  }

  /** Ingående arkiv: the archives of one arkivbildare, by name (after 017 only those of arkivscheman). */
  async findByCreator(archiveCreatorId: number): Promise<Archive[]> {
    return this.qb().where({ archiveCreatorId }).orderBy("name");
  }
}