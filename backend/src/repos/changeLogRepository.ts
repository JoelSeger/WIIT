import type { Knex } from "knex";
import { CrudRepository } from "./crudRepository";
import type { ChangeLog } from "../models/changeLog";
import { NotFoundError } from "../services/errorService";

export interface requestChangeLog {
    requestedLimit: number;
    returnedCount: number;
    logs: ChangeLog[];
}

/** change_log is append-only (migration 005): this repository only adds rows. */
export class ChangeLogRepository extends CrudRepository<ChangeLog> {
  constructor(knex: Knex) {
    super(knex, "change_log");
  }

    //TODO: DOES THE DATABASE CHANGE "CHANGEDAT" WHEN UPDATED???
  //ID and changedAt should be handled by the database not the program.
    async record(entry: Omit<ChangeLog, "id" | "changedAt">): Promise<void> {
        await this.qb()
            .insert({
                ...entry,
                changedAt: new Date()
            });
    }

    /**
     * Several rows at once, for a change that touches many nodes. Call inside the transaction
     * of the change itself. 200 rows x 9 columns = 1800 parameters (SQL Server allows 2100).
     */
    async recordMany(entries: Omit<ChangeLog, "id" | "changedAt">[]): Promise<void> {
        const changedAt = new Date();
        for (let i = 0; i < entries.length; i += 200) {
            const rows = entries.slice(i, i + 200).map((entry) => ({ ...entry, changedAt }));
            await this.qb().insert(rows);
        }
    }

    async viewChangeLog(page:number = 1): Promise<requestChangeLog> {
        // number of items on each page
        const safePageSize = 20;
        // to not have negative numbers
        const safePage = Math.max(1, page);
        // in order to fetch new pages we need to change what to show on each
        const offset = (safePage - 1) * safePageSize;

        let logs: ChangeLog[] = await this.qb()
                .select("*")
                .orderBy("changed_at", "desc")
                .limit(safePageSize)
                .offset(offset);

        if (!logs) throw new NotFoundError(`No logs were found`);

        if (logs.length === 0) logs = [];

        return {
            requestedLimit: safePageSize,
            returnedCount: logs.length,
            logs: logs
        }
    }
}
