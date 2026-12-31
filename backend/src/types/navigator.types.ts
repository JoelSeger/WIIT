/** One structure in the menu. version tells two structures with the same name apart. */
export interface NavigatorStructure {
  id: number;
  name: string;
  version: string | null;
  structureType: string;
  isPublished: boolean;
}

export interface NavigatorArchiveCreator {
  id: number;
  name: string;
  structures: NavigatorStructure[];
}

/** GET /api/structures/navigator: the menu, already grouped. Every list is sorted by name. */
export interface Navigator {
  archiveCreators: NavigatorArchiveCreator[];
  /** Förvaringar: they never belong to an arkivbildare. */
  storages: NavigatorStructure[];
  /** Only filled for editors, e.g. an old import without an arkivbildare. */
  withoutArchiveCreator: NavigatorStructure[];
}
