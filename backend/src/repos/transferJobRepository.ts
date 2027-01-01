import type { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import type { TransferJob } from "../models/transferJob";

export class TransferJobRepository extends CrudRepository<TransferJob> {
    constructor(knex: Knex) {
        super(knex, "transfer_jobs");
    }

    /**
     * Keeps the import/export history of a structure that is about to be deleted: the rows stay,
     * only their link to the structure is cleared (transfer_jobs.structure_id is nullable).
     */
    async detachStructure(structureId: number): Promise<void> {
        await this.qb().where({ structureId }).update({ structureId: null });
    }
}