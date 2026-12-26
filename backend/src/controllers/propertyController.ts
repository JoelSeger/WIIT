import { Request, Response } from "express";
import { PropertyOwner, PropertyService } from "../services/propertyService";
import { BaseController } from "./baseController";
import { FieldDefinition } from "../models/property/propertyDefinition";
import { PropertyOption } from "../models/property/propertyOption";
import session from "express-session";

export class PropertyController extends BaseController {
    constructor(private readonly service: PropertyService) { super() };

    private isPropertyOwner(x: unknown): x is PropertyOwner {
      if (typeof x !== "object" || x === null) return false;
      const o = x as Record<string, unknown>;
      switch (o.kind) {
        case "archive_creator": return true;
        case "node_type":       return typeof o.nodeTypeId === "number";
        case "structure_type":  return typeof o.structureType === "string";
        default:                return false;
      }
    }

    getOwnerProperties = async (req: Request, res: Response): Promise<void> => {
        try {
            const owner: PropertyOwner = req.body;
            if (owner !== undefined && !this.isPropertyOwner(owner)) {
                this.error(res, "Invalid owner", 400);
              return;
            }
            const properties = await this.service.listForOwner(owner);
            this.success(res, properties);
        } catch (err) {
            this.handleError(res, err)
        }
    }

    createProperty = async (
        req: Request<{}, {}, {
            property: Omit<FieldDefinition, "id">;
            owner?: PropertyOwner;
            tabKey?: string;
            propertyOptions?: Omit<PropertyOption, "id" | "propertyDefinitionId" | "isActive" | "sortOrder">[];
        }>, res: Response): Promise<void> => {
        try {
            const { property, owner, tabKey, propertyOptions } = req.body;

            const user = this.getUser(req, res);

            if (owner !== undefined && !this.isPropertyOwner(owner)) {
                this.error(res, "Invalid owner", 400);
                return;
            }

            const created = await this.service.createProperty(user.id, property, owner, tabKey, propertyOptions);
            this.success(res, created);
        } catch (err) {
            this.handleError(res, err);
        }
    }

    deleteProperty = async (req: Request, res: Response): Promise<void> => {
        try {
            const user = this.getUser(req, res);
            const propertyId = this.nodeId(req);
            const deleted = await this.service.deleteProperty(user.id, propertyId);
            this.success(res, deleted);
        } catch (err) {
            this.handleError(res, err);
        }
    }

    editProperty = async (req: Request<{}, {}, { label: string, helpText: string, isPublic: boolean }>, res: Response): Promise<void> => {
        try {
            const user = this.getUser(req, res);
            const id = this.nodeId(req);
            const { label, helpText, isPublic } = req.body ?? {};
            const edited = await this.service.editProperty(user.id, id, { label, helpText, isPublic });
            this.success(res, edited);
        } catch (err) {
            this.handleError(res, err);
        }
    }

    setActive = async (req: Request<{}, {}, { isActive: boolean; }>, res: Response): Promise<void> => {
        try {
            const user = this.getUser(req, res);
            const id = this.nodeId(req);
            const { isActive } = req.body;
            const edited = await this.service.setPropertyActive(user.id, id, isActive);
            this.success(res, edited);
        } catch (err) {
            this.handleError(res, err);
        }
    }

    attachProperty = async (req: Request<{}, {}, {
        owner: PropertyOwner;
        propertyDefinitionId: number;
        tabKey?: string;
    }>, res: Response): Promise<void> => {
        try {
            const { owner, propertyDefinitionId, tabKey } = req.body;
            if (owner !== undefined && !this.isPropertyOwner(owner)) {
                this.error(res, "Invalid owner", 400);
                return;
            }
            await this.service.attachPropertyToOwner(owner, propertyDefinitionId, tabKey);
            this.success(res, null);
        } catch (err) {
            this.handleError(res, err);
        }
    }

    dettachProperty = async (req: Request<{}, {}, { owner: PropertyOwner; propertyDefinitionId: number; }>, res: Response): Promise<void> => {
        try {
            const { owner, propertyDefinitionId } = req.body;
            if (owner !== undefined && !this.isPropertyOwner(owner)) {
                this.error(res, "Invalid owner", 400);
                return;
            }
            await this.service.detachProperty(owner, propertyDefinitionId);
            this.success(res, null);
        } catch (err) {
            this.handleError(res, err);
        }
    }
}
