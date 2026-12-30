import type { Request, Response } from "express";
import { BaseController } from "./baseController";
import { ArchiveCreatorService } from "../services/archiveCreatorService";
import { ArchiveCreatorQueryService } from "../services/archiveCreatorQueryService";
import {
    parseArchiveCreatorId,
    parseCreateArchiveCreatorBody,
    parseDeleteArchiveCreatorRequest,
    parseEditArchiveCreatorBody,
} from "./archiveCreatorParsers";
import { parsePublishBody } from "./requestParsers";

export class ArchiveCreatorController extends BaseController {
    constructor(
        private readonly commands: ArchiveCreatorService,
        private readonly queries: ArchiveCreatorQueryService,
    ) {
        super();
    }

    /** GET /api/archive-creators – id, name, parent … of every creator, for menus. */
    list = async (_req: Request, res: Response): Promise<void> => {
        try {
            this.success(res, await this.queries.list());
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };

    /** GET /api/archive-creators/:id/form – the columns and every tab of the page, with fields and values. */
    getDetails = async (req: Request, res: Response): Promise<void> => {
        try {
            this.success(res, await this.queries.getDetails(parseArchiveCreatorId(req.params.id)));
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };

    /** POST /api/archive-creators/create – createdBy comes from the logged-in user, never from the body. */
    create = async (req: Request, res: Response): Promise<void> => {
        try {
            const creator = parseCreateArchiveCreatorBody(req.body);
            const result = await this.commands.create({ creator, createdBy: req.user?.id ?? null });
            res.status(201);
            this.success(res, result, "Archive creator created successfully.");
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };

    /** PATCH /api/archive-creators/:id/publish   body: { isPublished: true | false } */
    setPublished = async (req: Request, res: Response): Promise<void> => {
        try {
            const id = parseArchiveCreatorId(req.params.id);
            const isPublished = parsePublishBody(req.body);
            this.success(res, await this.commands.setPublished(id, isPublished, req.user?.id ?? null));
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };

    /** PATCH /api/archive-creators/:id – partial update, answers with the updated page. */
    edit = async (req: Request, res: Response): Promise<void> => {
        try {
            const archiveCreatorId = parseArchiveCreatorId(req.params.id);
            const changes = parseEditArchiveCreatorBody(req.body);
            this.success(
                res,
                await this.commands.edit({ archiveCreatorId, changes, updatedBy: req.user?.id ?? null }),
                "Archive creator updated",
            );
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };

    /**
     * GET /api/archive-creators/:id/delete-check – what is left under the arkivbildare. The page calls
     * this before it asks the user to confirm a delete.
     */
    getDeleteCheck = async (req: Request, res: Response): Promise<void> => {
        try {
            this.success(res, await this.queries.getDeleteCheck(parseArchiveCreatorId(req.params.id)));
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };

    /**
     * DELETE /api/archive-creators/:id/delete?confirm=true (F1.5.3) – only an arkivbildare with nothing
     * under it, and only when the user has confirmed. 409 when a structure, an arkiv or an arkivbildare
     * is left under it; 400 when the confirmation is missing.
     */
    delete = async (req: Request, res: Response): Promise<void> => {
        try {
            const request = parseDeleteArchiveCreatorRequest(req.params.id, req.query.confirm, req.user?.id ?? null);
            this.success(res, await this.commands.delete(request), "Archive creator deleted");
        } catch (err: unknown) {
            this.handleError(res, err);
        }
    };
}