/** Shared fakes for the archive creator unit tests: every repository method is a jest.fn(). */
import type { ArchiveCreator } from '../models/archive/archiveCreator';
import type { ArchiveCreatorField } from '../models/archive/archiveCreatorProperty';
import type { PropertyTab } from '../models/property/propertyTab';
import type { Repositories } from '../repos/repositories';

export const makeCreator = (o: Partial<ArchiveCreator> = {}): ArchiveCreator =>
    ({ id: 1, name: 'Malmö universitet', creatorType: 'corporate', isPublished: false, parentId: null, ...o });

export const makeField = (o: Partial<ArchiveCreatorField> = {}): ArchiveCreatorField => ({
    id: 1, key: 'beteckning', label: 'Beteckning', dataType: 'text', isPublic: true, eadElement: null,
    helpText: null, isActive: true, isRepeatable: false, hasOwnPublished: false,
    tabKey: 'allmant', groupKey: null, sortOrder: 0, isRequired: false, ...o,
});

export const makeTab = (key: string, kind: PropertyTab['kind'] = 'fields'): PropertyTab =>
    ({ key, label: key.toUpperCase(), kind, sortOrder: 0, isActive: true });

export const makeRepos = () => {
    const m = {
        archiveCreators: {
            findById: jest.fn(),
            findByExternalId: jest.fn(),
            findChildren: jest.fn().mockResolvedValue([]),
            findSiblings: jest.fn().mockResolvedValue([]),
            findSummaries: jest.fn().mockResolvedValue([]),
            findClassificationStructures: jest.fn().mockResolvedValue([]),
            findBranchIds: jest.fn().mockResolvedValue([]),
            setPublished: jest.fn().mockResolvedValue([]),
            create: jest.fn(),
            update: jest.fn(),
        },
        archiveCreatorProperties: {
            findActiveFields: jest.fn().mockResolvedValue([]),
            findConfiguredTabs: jest.fn().mockResolvedValue([]),
            findValues: jest.fn().mockResolvedValue([]),
            replaceValues: jest.fn(),
        },
        propertyDefinitions: {
            findActiveTabs: jest.fn().mockResolvedValue([makeTab('allmant')]),
            findActiveOptions: jest.fn().mockResolvedValue([]),
        },
        archives: {
            findByCreator: jest.fn().mockResolvedValue([]),
            setPublishedByCreators: jest.fn().mockResolvedValue([]),
        },
        structures: {
            findByCreators: jest.fn().mockResolvedValue([]),
            setPublished: jest.fn(),
        },
        nodes: {
            setPublishedByStructure: jest.fn().mockResolvedValue([]),
        },
        changeLog: { record: jest.fn(),
            recordMany: jest.fn()},
    };
    return { m, repos: m as unknown as Repositories };
};