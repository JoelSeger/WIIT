import type { Structure } from "../models/structure/structure";

import type {
  CreateStructureRequest,
} from "../types/structureCreation.types";
import type { StructureTabData, StructureTabDataPatch } from "../models/structure/structureTabData";
import { ConflictError, NotFoundError, ValidationError } from "./errorService";
import { assertValidPreviousVersion, validateFieldInputs } from "./structureTabDataRules";
import { UnitOfWork } from "../config/db";

export interface CreateStructureResult {
  structure: Structure;
  /** Under arbete, Listas i navigatorn and Beskrivningsfält of the new structure. */
  tabData: StructureTabData;
}

/**
 * Creates a klassificeringsstruktur under an EXISTING arkivbildare (migration 017: the structure
 * points at its arkivbildare directly, with no arkiv in between).
 *
 * Making an arkivbildare is not done here: that is ArchiveCreatorService (POST
 * /api/archive-creators/create). This service only checks that the arkivbildare it is given exists.
 */
export class StructureCreationService {
  constructor(private readonly uow: UnitOfWork) {}

  async create(
      request: CreateStructureRequest,
  ): Promise<CreateStructureResult> {
    const code = request.structure.code?.trim();
    const name = request.structure.name?.trim();
    if (!code) throw new ValidationError("Structure code is required.");
    if (!name) throw new ValidationError("Structure name is required.");
    if (request.archiveCreatorId === undefined || request.archiveCreatorId === null) {
      throw new ValidationError("archiveCreatorId is required.");
    }

    if (await this.uow.repos.structures.findByCode(code)) {
      throw new ConflictError(`A structure with code '${code}' already exists.`);
    }

    return this.uow.run(async (repos) => {

      // 1. The arkivbildare the structure belongs to must exist
      const creator = await repos.archiveCreators.findById(request.archiveCreatorId);
      if (!creator) {
        throw new NotFoundError("Archive creator not found.");
      } 

      // 2. The Allmänt / Beskrivning tabs: checked before anything about the structure is written.
      const previousStructureId = request.structure.previousStructureId ?? null;
      if (previousStructureId !== null) {
        await assertValidPreviousVersion(repos.structures, null, "klassificering", previousStructureId);
      }
      const fieldValues = request.structure.fields && request.structure.fields.length > 0
          ? validateFieldInputs(await repos.dbStructureTabData.findDefinitions("klassificering"), request.structure.fields)
          : [];

      // 3. Create the structure, directly under its arkivbildare
      const now = new Date();

      const structure = await repos.structures.create({
        code,
        name,
        structureType: "klassificering",
        description: request.structure.description ?? null,
        validFrom: request.structure.validFrom ?? null,
        validTo: request.structure.validTo ?? null,
        isPublished: false,
        agencyCode: request.structure.agencyCode ?? null,
        agencyName: request.structure.agencyName ?? null,
        languageCode: request.structure.languageCode ?? "swe",
        license: request.structure.license ?? null,
        version: request.structure.version ?? null,
        previousStructureId,
        archiveCreatorId: creator.id,
        externalId: request.structure.externalId ?? null,
        createdAt: now,
        createdBy: request.createdBy,
        updatedAt: now,
        updatedBy: request.createdBy,
      });

      // 4. Under arbete, Listas i navigatorn and Beskrivningsfält.
      const tabDataPatch: StructureTabDataPatch = {};
      if (request.structure.isUnderWork !== undefined) tabDataPatch.isUnderWork = request.structure.isUnderWork;
      if (request.structure.isListedInNavigator !== undefined) {
        tabDataPatch.isListedInNavigator = request.structure.isListedInNavigator;
      }
      if (fieldValues.length > 0) tabDataPatch.fields = fieldValues;
      if (Object.keys(tabDataPatch).length > 0) {
        await repos.dbStructureTabData.save(structure.id, tabDataPatch, request.createdBy);
      }

      return {
        structure,
        tabData: await repos.dbStructureTabData.find(structure.id),
      };
    });
  }
}
