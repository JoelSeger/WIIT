import { UnitOfWork } from "../config/db";
import { requestChangeLog } from "../repos/changeLogRepository";

export class ChangeLogService {
    constructor(private readonly uow: UnitOfWork) { }

    async viewChangeLog(page: number): Promise<requestChangeLog> {
      const logs = await this.uow.repos.changeLog.viewChangeLog(page);
      return logs;
    }
}
