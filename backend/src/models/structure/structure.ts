// camelCase: knex-stringcase maps snake_case columns to these names on read and write.
export interface Structure {
  id: number;
  code: string;
  name: string;
  structureType: "klassificering" | "arkivschema" | "forvaring";
  description: string | null;
  validFrom: Date | null;
  validTo: Date | null;
  isPublished: boolean;
  // Migration 013 (12). Always set when read from the database; optional so that code and
  // tests that build a Structure without them still compile. The database defaults apply.
  isUnderWork?: boolean;          // "Under arbete"
  isListedInNavigator?: boolean;  // "Listas i navigatorn"
  agencyCode: string | null;
  agencyName: string | null;
  languageCode: string;
  license: string | null;
  version: string | null;
  previousStructureId: number | null;
  // Migration 017: the arkivbildare of a klassificeringsstruktur or an arkivschema. NULL for a
  // Förvaring. Optional for the same reason as isUnderWork.
  archiveCreatorId?: number | null;
  externalId: string | null;
  createdAt?: Date;
  createdBy?: number | null;
  updatedAt?: Date;
  updatedBy?: number | null;
}
