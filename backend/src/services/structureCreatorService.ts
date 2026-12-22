import type { Structure } from "../models/structure/structure";
import type { StructureTabData, StructureTabDataPatch } from "../models/structure/structureTabData";
import type { Repositories } from "../repos/repositories";
import type { CreateStructureRequest } from "../types/structureCreation.types";
import { slug } from "../ead/eadImport";
import { assertValidPreviousVersion, validateFieldInputs } from "./structureTabDataRules";
import { UnitOfWork } from "../config/db";
import { ConflictError, NotFoundError, ValidationError } from "../helper/errors";

type CreatableType = Extract<Structure["structureType"], "klassificering" | "forvaring">;

/**
 * The structure types that can be created, and whether a structure of the type belongs to an
 * arkivbildare. A type that is not here cannot be created (an arkivschema is only imported).
 * The rule comes from the standards, not from a setting, so it is code and not a table.
 */
const STRUCTURE_TYPE_RULES: Record<CreatableType, { needsArchiveCreator: boolean }> = {
  klassificering: { needsArchiveCreator: true },
  forvaring: { needsArchiveCreator: false },
};

const isCreatable = (type: string): type is CreatableType => Object.hasOwn(STRUCTURE_TYPE_RULES, type);

/** structures.code is at most 50 characters. */
const MAX_CODE = 50;

export interface CreateStructureResult {
  structure: Structure;
  /** Under arbete, Listas i navigatorn and Beskrivningsfält of the new structure. */
  tabData: StructureTabData;
}

/**
 * Creates an empty, unpublished structure: a klassificeringsstruktur under an EXISTING arkivbildare
 * (the structure points at it directly, with no arkiv in between), or a Förvaring, which belongs to
 * no arkivbildare.
 *
 * Making an arkivbildare is not done here: that is ArchiveCreatorService (POST
 * /api/archive-creators/create). This service only checks that the arkivbildare it is given exists.
 */
export class StructureCreationService {
  constructor(private readonly uow: UnitOfWork) {}

  async create(request: CreateStructureRequest): Promise<CreateStructureResult> {
    const { structureType } = request.structure;
    const name = request.structure.name?.trim();
    if (!name) throw new ValidationError("Structure name is required.");
    if (!isCreatable(structureType)) {
      throw new ValidationError(`A structure of type '${structureType}' cannot be created.`);
    }

    const archiveCreatorId = request.archiveCreatorId ?? null;
    const { needsArchiveCreator } = STRUCTURE_TYPE_RULES[structureType];
    if (needsArchiveCreator && archiveCreatorId === null) {
      throw new ValidationError(`archiveCreatorId is required for a structure of type '${structureType}'.`);
    }
    if (!needsArchiveCreator && archiveCreatorId !== null) {
      throw new ValidationError(`A structure of type '${structureType}' does not belong to an arkivbildare.`);
    }

    // One transaction: if a step fails, nothing is saved.
    return this.uow.run(async (repos) => {

      // 1. The arkivbildare the structure belongs to must exist
      if (archiveCreatorId !== null && !(await repos.archiveCreators.findById(archiveCreatorId))) {
        throw new NotFoundError("Archive creator not found.");
      }

      // 2. The Allmänt / Beskrivning tabs: checked before anything about the structure is written.
      const previousStructureId = request.structure.previousStructureId ?? null;
      if (previousStructureId !== null) {
        await assertValidPreviousVersion(repos.structures, null, structureType, previousStructureId);
      }
      const fieldValues = request.structure.fields && request.structure.fields.length > 0
          ? validateFieldInputs(await repos.dbStructureTabData.findDefinitions(structureType), request.structure.fields)
          : [];

      // 3. Create the structure
      const now = new Date();

      const structure = await repos.structures.create({
        code: await this.chooseCode(repos, request.structure.code, name),
        name,
        structureType,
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
        archiveCreatorId,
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

      // 5. Traceability
      await repos.changeLog.record({
        entityType: "structure",
        entityId: structure.id,
        structureId: structure.id,
        action: "create",
        oldValue: null,
        newValue: JSON.stringify(structure),
        comment: null,
        changedBy: request.createdBy,
      });

      return {
        structure,
        tabData: await repos.dbStructureTabData.find(structure.id),
      };
    });
  }

  /**
   * A code that was sent is used as it is and must be free. Otherwise it is made from the name, the
   * same way as in the import, with _2, _3 … after it when the code is taken.
   */
  private async chooseCode(repos: Repositories, sent: string | null | undefined, name: string): Promise<string> {
    const wanted = sent?.trim();
    if (wanted) {
      if (await repos.structures.findByCode(wanted)) {
        throw new ConflictError(`A structure with code '${wanted}' already exists.`);
      }
      return wanted;
    }

    const base = slug(name);
    let code = base.slice(0, MAX_CODE);
    for (let i = 2; await repos.structures.findByCode(code); i++) {
      const suffix = `_${i}`;
      code = base.slice(0, MAX_CODE - suffix.length) + suffix;
    }
    return code;
  }
}
