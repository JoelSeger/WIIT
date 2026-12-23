import { Request, Response } from "express";
import { BaseController } from "./baseController";
import { TabOwner, TabService } from "../services/tabService";

export class TabController extends BaseController {
    constructor(private readonly service: TabService) {
        super()
    }

    private isTabOwner(x: unknown): x is TabOwner {
      if (typeof x !== "object" || x === null) return false;
      const o = x as Record<string, unknown>;
      switch (o.kind) {
        case "archive_creator": return true;
        case "node_type":       return typeof o.nodeTypeId === "number";
        case "structure_type":  return typeof o.structureType === "string";
        default:                return false;
      }
    }

    getAllTabs = async (req: Request, res: Response): Promise<void> => {
        try {
            this.success(res, await this.service.listAll());
        } catch (err) {
            this.handleError(res, err);
        }
    }

    getOwnerTabs = async (req: Request, res: Response): Promise<void> => {
        try {
            const owner: TabOwner = req.body;
            if (owner !== undefined && !this.isTabOwner(owner)) {
                this.error(res, "Invalid owner", 400);
              return;
            }
            const tabs = await this.service.listForOwner(owner);
            this.success(res, tabs);
        } catch (err) {
            this.handleError(res, err);
        }
    }

    createTab = async (
      req: Request<{}, {}, { label: string; isActive?: boolean; owner?: TabOwner }>,
      res: Response
    ): Promise<void> => {
    try {
        const { label, isActive, owner } = req.body;

        const user = this.getUser(req, res);

        if (owner !== undefined && !this.isTabOwner(owner)) {
            this.error(res, "Invalid owner", 400);
          return;
        }

        const tab = await this.service.createTab(user.id, { label, isActive, owner });
        this.success(res, tab);
      } catch (err) {
        this.handleError(res, err);
      }
    };

    renameTab = async (
      req: Request<{}, {}, { key: string; label: string; }>,
      res: Response
    ): Promise<void> => {
        try {
            const { key, label } = req.body;
            const user = this.getUser(req, res);
            const updatedTab = await this.service.renameTab(user.id, key, label);
            this.success(res, updatedTab);
        } catch (err) {
            this.handleError(res, err);
        }
    }

    setActiveTab = async (
      req: Request<{}, {}, { key: string; isActive: boolean; }>,
      res: Response
    ): Promise<void> => {
        try {
            const { key, isActive } = req.body;
            const user = this.getUser(req, res);
            const updatedTab = await this.service.setTabActive(user.id, key, isActive);
            this.success(res, updatedTab);
        } catch (err) {
            this.handleError(res, err);
        }
    }

    attachTab = async (
      req: Request<{}, {}, { key: string; owner: TabOwner; }>,
      res: Response
    ): Promise<void> => {
        try {
            const { key, owner } = req.body;

            if (owner !== undefined && !this.isTabOwner(owner)) {
                this.error(res, "Invalid owner", 400);
              return;
            }

            await this.service.attachTab(owner, key);
            this.success(res, null);
        } catch (err) {
            this.handleError(res, err);
        }
    }

    dettachTab = async (
      req: Request<{}, {}, { key: string; owner: TabOwner; }>,
      res: Response
    ): Promise<void> => {
        try {
            const { key, owner } = req.body;

            const user = this.getUser(req, res);

            if (owner !== undefined && !this.isTabOwner(owner)) {
                this.error(res, "Invalid owner", 400);
              return;
            }

            await this.service.detachTab(user.id, owner, key);
            this.success(res, null);
        } catch (err) {
            this.handleError(res, err);
        }
    }
}
