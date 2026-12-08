import type { Request, Response } from "express";
import { ChangeLogService } from "../services/changeLogService";
import { BaseController } from "./baseController";
import { NotFoundError } from "../services/errorService";

export class ChangeLogController extends BaseController {
    constructor(private readonly service: ChangeLogService) {
        super();
    }

    viewChangeLog = async (req: Request, res: Response): Promise<void> => {
        try {
            const logs = await this.service.viewChangeLog(req.body.page);
            if(logs.logs.length === 0) this.handleError(res, new NotFoundError("No logs found"))
            this.success(res, logs);
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    }
}
