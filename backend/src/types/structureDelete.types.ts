/** F1.1.4, F1.3.4 – delete a klassificeringsstruktur or a Förvaring that has no nodes. */
export interface DeleteStructureRequest {
    structureId: number;
    /** Taken from the logged-in user by the controller – never from the request body. */
    deletedBy: number | null;
}

/** What the caller gets back: enough to update the UI, since the structure no longer exists. */
export interface DeletedStructure {
    id: number;
    code: string;
    name: string;
}
