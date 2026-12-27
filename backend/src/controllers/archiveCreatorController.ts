import type { Request, Response } from "express";
import { BaseController } from "./baseController";
import { ArchiveCreatorService } from "../services/archiveCreatorService";
import { ArchiveCreatorQueryService } from "../services/archiveCreatorQueryService";
import {
    parseArchiveCreatorId,
    parseCreateArchiveCreatorBody,
    parseEditArchiveCreatorBody,
} from "./archiveCreatorParsers";
import { parsePublishBody } from "./requestParsers";

/** The Klara "Arkivbildare" page: create, read and edit. */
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
}
