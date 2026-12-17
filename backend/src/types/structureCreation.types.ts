import type { StructureFieldInput } from "./structureDetails.types";

export interface NewStructureInput {
  /** klassificering or forvaring. Which types can be created is decided in structureCreatorService. */
  structureType: string;
  name: string;
  /** Optional. Left out: made from the name ("Arkivförteckning 2024 -" becomes "arkivforteckning_2024"). */
  code?: string | null;
  version?: string | null;
  description?: string | null;
  validFrom?: Date | null;
  validTo?: Date | null;
  agencyCode?: string | null;
  agencyName?: string | null;
  languageCode?: string | null;
  license?: string | null;
  externalId?: string | null;

  // Allmänt tab
  /** Föregående version. */
  previousStructureId?: number | null;
  /** Under arbete. Default false. */
  isUnderWork?: boolean;
  /** Listas i navigatorn. Default true. */
  isListedInNavigator?: boolean;

  // Beskrivning tab: the rows of the Beskrivningsfält table (description is above)
  fields?: StructureFieldInput[];
}

export interface CreateStructureRequest {
  /** Set by the controller from the logged-in user. Any value sent by the client is ignored. */
  createdBy: number | null;

  /**
   * The arkivbildare the structure belongs to. Required for a klassificeringsstruktur, not allowed
   * for a Förvaring. It must already exist: an arkivbildare is made with
   * POST /api/archive-creators/create, not here.
   */
  archiveCreatorId?: number | null;

  structure: NewStructureInput;
}
