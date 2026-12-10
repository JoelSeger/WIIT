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
            const pageParam = typeof req.query.page === "string" ? req.query.page : undefined;
            const rawPage = pageParam ? Number.parseInt(pageParam, 10) : Number.NaN;
            const page = Number.isNaN(rawPage) || rawPage < 1 ? 1 : rawPage;
            const logs = await this.service.viewChangeLog(page);
            this.success(res, logs);
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    }
}
