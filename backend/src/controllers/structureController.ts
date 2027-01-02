import type { Response, Request } from 'express';
import { StructureEditService } from "../services/structureEditService";
import { NavigatorService } from "../services/navigatorService";
import { BaseController } from "./baseController";
import { hasRole } from '../middleware/auth';
import { parsePublishBody } from './requestParsers';

export class StructureController extends BaseController {
    constructor(
        private readonly service: StructureEditService,
        private readonly navigator: NavigatorService,
    ) {
        super();
    }
    /** PATCH /api/structures/:id/publish   body: { isPublished: true | false } */
    setPublished = async (req: Request, res: Response): Promise<void> => {
        try {
            const id = this.nodeId(req);
            const isPublished = parsePublishBody(req.body);
            const data = await this.service.setPublished(id, isPublished, req.user?.id ?? null);
            this.success(res, data);
        } catch (err: any) {
            this.handleError(res, err);
        }
    }

    findSummaries = async (req: Request, res: Response): Promise<void> => {
        try {
            const type = typeof req.query.type === "string" ? req.query.type : undefined;
            const publicOnly = !hasRole(req, "editor");
            const data = await this.service.findSummaries(type, publicOnly)
            this.success(res, data)
        } catch (err: any) {
            this.handleError(res, err);
        }
    }

    /** GET /api/structures/navigator   the menu, grouped by arkivbildare */
    getNavigator = async (req: Request, res: Response): Promise<void> => {
        try {
            const publicOnly = !hasRole(req, "editor");
            const data = await this.navigator.getNavigator(publicOnly);
            this.success(res, data);
        } catch (err: any) {
            this.handleError(res, err);
        }
    }
}
