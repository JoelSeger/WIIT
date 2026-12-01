import type { Response, Request } from 'express';
import { StructureEditService } from "../services/structureEditService";
import { BaseController } from "./baseController";
import { NotFoundError } from '../services/errorService';
import { hasRole } from '../middleware/auth';

export class StructureController extends BaseController {
    constructor(private readonly service: StructureEditService) {
        super();
    }
    // PUT /api/structures/:id/publish
    flipPublished = async (req: Request, res: Response): Promise<void> => {
        try {
            if (!req.user) this.unauthorized(res);
            if (req.user == undefined) throw new NotFoundError("User not found");
            const id = this.nodeId(req);
            const data = await this.service.flipPublished(id, req.user.id);
            this.success(res, data);
        } catch (err: any) {
            this.handleError(res, err);
        }
    }

    findSummeries = async (req: Request, res: Response): Promise<void> => {
        try {
            if (!req.user) this.unauthorized(res);
            if (req.user == undefined) throw new NotFoundError("User not found");
            const type = typeof req.query.type === "string" ? req.query.type : undefined;
            const publicOnly = !hasRole(req, "editor");
            const data = await this.service.findSummeries(type, publicOnly)
            this.success(res, data)
        } catch (err: any) {
            this.handleError(res, err);
        }
    }
}
