/**
 Unit tests for NodeRelationService (services/nodeRelationService.ts).
 A relation is a link between two nodes, for example a handlingstyp that "förvaras i" a
 node in a Förvaring.
 The service gets its repositories from a UnitOfWork. The test gives it a fake one:
 uow.repos holds five plain objects full of jest.fn() (nodes, structures, relationTypes,
 nodeRelations and changeLog), and uow.run, which normally opens a transaction, just runs
 the work right away with those same objects. Nothing here touches any db.
 Which node type may have which relation is data in the db (relation_type_rules), so the
 tests decide what relationTypes.isAllowed answers.
 Covers listForNode (both directions, the labels, what the public may see), createRelation
 (all the checks, the save and the change log row) and removeRelation (from both ends, the
 change log row and a relation that does not belong to the node).


 Test Naming Convention: _TCnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing TC id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests
    (check the highest TC id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the TCnnn part stays.
 */


import type { UnitOfWork } from '../config/db';
import type { Node } from '../models/node/node';
import type { NodeRelation } from '../models/node/nodeRelation';
import type { RelationType } from '../models/relationType';
import { ConflictError, NotFoundError, ValidationError } from '../services/errorService';
import { NodeRelationService } from '../services/nodeRelationService';
import type { CreateRelationRequest, RelationRow } from '../types/nodeRelation.types';


/* setup for the tests */

/* Node 5 is the handlingstyp (structure 10), node 70 is the place where it is kept (structure 20) */
const makeNode = (overrides: Partial<Node> = {}): Node => ({
    id: 5,
    structureId: 10,
    parentId: 2,
    nodeTypeId: 100,
    referenceCode: '1.2',
    previousReferenceCode: null,
    title: 'Faktura',
    sortOrder: 0,
    isPublished: true,
    externalId: null,
    validFrom: null,
    validTo: null,
    description: null,
    portalUrl: null,
    sourceUpdatedAt: null,
    sourceUpdatedBy: null,
    ...overrides,
});

const makeType = (overrides: Partial<RelationType> = {}): RelationType => ({
    id: 1,
    code: 'forvaras_i',
    name: 'förvaras i',
    inverseName: 'innehåller',
    eadElement: 'physloc',
    isActive: true,
    ...overrides,
});

const makeRelation = (overrides: Partial<NodeRelation> = {}): NodeRelation => ({
    id: 40,
    relationTypeId: 1,
    fromNodeId: 5,
    toNodeId: 70,
    validFrom: null,
    validTo: null,
    note: 'en anteckning',
    ...overrides,
});

/* One row as the repository gives it back: the relation plus the node at the other end */
const makeRow = (overrides: Partial<RelationRow> = {}): RelationRow => ({
    relationId: 40,
    relationType: 'forvaras_i',
    name: 'förvaras i',
    inverseName: 'innehåller',
    nodeId: 70,
    referenceCode: 'H1',
    title: 'Hylla 1',
    isPublished: true,
    nodeType: 'Hylla',
    structureId: 20,
    structureName: 'Centralarkivet',
    structureType: 'forvaring',
    note: 'en anteckning',
    validFrom: '2026-01-01',
    validTo: null,
    ...overrides,
});

const makeRequest = (overrides: Partial<CreateRelationRequest> = {}): CreateRelationRequest => ({
    fromNodeId: 5,
    relationTypeCode: 'forvaras_i',
    toNodeId: 70,
    note: 'en anteckning',
    validFrom: '2026-01-01',
    validTo: null,
    createdBy: 7,
    ...overrides,
});


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('NodeRelationService', () => {
    let nodes: { findById: jest.Mock; filterPubliclyVisible: jest.Mock };
    let structures: { findById: jest.Mock };
    let relationTypes: { findActiveByCode: jest.Mock; isAllowed: jest.Mock; findAllowedFrom: jest.Mock };
    let relations: {
        findByNode: jest.Mock;
        existsLink: jest.Mock;
        createRelation: jest.Mock;
        findOne: jest.Mock;
        delete: jest.Mock;
    };
    let changeLog: { record: jest.Mock };
    let uow: { repos: unknown; run: jest.Mock };
    let service: NodeRelationService;

    /* Sets what findByNode gives back for each direction */
    const giveRows = (outgoing: RelationRow[], incoming: RelationRow[]) => {
        relations.findByNode.mockImplementation(async (_nodeId: number, direction: string) =>
            direction === 'outgoing' ? outgoing : incoming);
    };

    beforeEach(() => {
        nodes = { findById: jest.fn(), filterPubliclyVisible: jest.fn() };
        structures = { findById: jest.fn() };
        relationTypes = { findActiveByCode: jest.fn(), isAllowed: jest.fn(), findAllowedFrom: jest.fn() };
        relations = {
            findByNode: jest.fn(),
            existsLink: jest.fn(),
            createRelation: jest.fn(),
            findOne: jest.fn(),
            delete: jest.fn(),
        };
        changeLog = { record: jest.fn() };

        /* by default both nodes exist and the relation is allowed and new */
        nodes.findById.mockImplementation(async (id: number) => {
            if (id === 5) return makeNode();
            if (id === 70) return makeNode({ id: 70, structureId: 20, nodeTypeId: 300, title: 'Hylla 1' });
            return undefined;
        });
        nodes.filterPubliclyVisible.mockImplementation(async (ids: number[]) => new Set(ids));
        structures.findById.mockResolvedValue({ id: 20, structureType: 'forvaring' });
        relationTypes.findActiveByCode.mockResolvedValue(makeType());
        relationTypes.isAllowed.mockResolvedValue(true);
        relationTypes.findAllowedFrom.mockResolvedValue([]);
        relations.existsLink.mockResolvedValue(false);
        relations.createRelation.mockResolvedValue(makeRelation());
        relations.findOne.mockResolvedValue(makeRelation());
        giveRows([], []);

        const repos = { nodes, structures, relationTypes, nodeRelations: relations, changeLog };
        uow = {
            repos,
            run: jest.fn(async (work: (r: typeof repos) => Promise<unknown>) => work(repos)),
        };

        service = new NodeRelationService(uow as unknown as UnitOfWork);
    });



    describe('listForNode', () => {

        /*
         Verifies the list for a logged-in user: relations from the node get the normal name
         ("förvaras i"), relations to the node get the name seen from the other side
         ("innehåller"), and the other node is grouped by itself in the answer. The relations
         this node type may get are included, and no check on published nodes is made.
         */
        test('_TC412_listForNode_mapsRelationsInBothDirections', async () => {
            const allowed = [{ relationType: 'forvaras_i', name: 'förvaras i', toStructureType: 'forvaring' }];
            relationTypes.findAllowedFrom.mockResolvedValue(allowed);
            giveRows([makeRow()], [makeRow({ relationId: 41, nodeId: 80, title: 'Avtal' })]);

            const result = await service.listForNode(5, false);

            expect(result.nodeId).toBe(5);
            expect(result.outgoing).toEqual([{
                relationId: 40,
                relationType: 'forvaras_i',
                label: 'förvaras i',
                node: {
                    id: 70,
                    referenceCode: 'H1',
                    title: 'Hylla 1',
                    nodeType: 'Hylla',
                    structureId: 20,
                    structureName: 'Centralarkivet',
                    structureType: 'forvaring',
                },
                note: 'en anteckning',
                validFrom: '2026-01-01',
                validTo: null,
            }]);
            expect(result.incoming).toHaveLength(1);
            expect(result.incoming[0]).toMatchObject({ relationId: 41, label: 'innehåller', node: { id: 80, title: 'Avtal' } });

            expect(relationTypes.findAllowedFrom).toHaveBeenCalledWith(100);
            expect(result.allowed).toEqual(allowed);
            expect(nodes.filterPubliclyVisible).not.toHaveBeenCalled();
        });


        /*
         Verifies that a relation type without a name for the other direction uses its normal
         name there too, so the label is never empty.
         */
        test('_TC413_listForNode_usesNormalNameWhenInverseNameIsMissing', async () => {
            giveRows([], [makeRow({ name: 'se även', inverseName: null })]);

            const result = await service.listForNode(5, false);

            expect(result.incoming[0]!.label).toBe('se även');
        });


        /*
         Verifies that a node that does not exist gives a NotFoundError and that no relations
         are loaded.
         */
        test('_TC414_listForNode_rejectsMissingNode', async () => {
            await expect(service.listForNode(999, false)).rejects.toThrow(NotFoundError);
            await expect(service.listForNode(999, false)).rejects.toThrow('Node 999 was not found');
            expect(relations.findByNode).not.toHaveBeenCalled();
        });


        /*
         Verifies that the public gets the same answer for a hidden node as for a missing one,
         so nobody can find out that an unpublished node exists.
         */
        test('_TC415_listForNode_hidesUnpublishedNodeFromPublic', async () => {
            nodes.filterPubliclyVisible.mockResolvedValue(new Set());

            await expect(service.listForNode(5, true)).rejects.toThrow(NotFoundError);
            await expect(service.listForNode(5, true)).rejects.toThrow('Node 5 was not found');
            expect(nodes.filterPubliclyVisible).toHaveBeenCalledWith([5]);
            expect(relations.findByNode).not.toHaveBeenCalled();
        });


        /*
         Verifies that the public only sees relations where the node at the other end is
         visible too, in both directions. The list of allowed relations is empty for the
         public, since they cannot create any.
         */
        test('_TC416_listForNode_leavesOutHiddenNodesForPublic', async () => {
            nodes.filterPubliclyVisible.mockImplementation(async (ids: number[]) =>
                new Set(ids.filter((id) => [5, 70, 80].includes(id))));
            giveRows(
                [makeRow({ relationId: 40, nodeId: 70 }), makeRow({ relationId: 42, nodeId: 71 })],
                [makeRow({ relationId: 41, nodeId: 80 }), makeRow({ relationId: 43, nodeId: 81 })],
            );

            const result = await service.listForNode(5, true);

            expect(nodes.filterPubliclyVisible).toHaveBeenLastCalledWith([70, 71, 80, 81]);
            expect(result.outgoing.map((r) => r.relationId)).toEqual([40]);
            expect(result.incoming.map((r) => r.relationId)).toEqual([41]);
            expect(result.allowed).toEqual([]);
            expect(relationTypes.findAllowedFrom).not.toHaveBeenCalled();
        });

    });



    describe('createRelation', () => {

        /*
         Verifies the normal case: the rule is checked with the relation type, the type of the
         first node and the structure type of the other node, then the relation is saved and
         given back. Everything happens in one uow.run.
         */
        test('_TC417_createRelation_savesAllowedRelation', async () => {
            const result = await service.createRelation(makeRequest());

            expect(uow.run).toHaveBeenCalledTimes(1);
            expect(relationTypes.findActiveByCode).toHaveBeenCalledWith('forvaras_i');
            expect(structures.findById).toHaveBeenCalledWith(20);
            expect(relationTypes.isAllowed).toHaveBeenCalledWith(1, 100, 'forvaring');
            expect(relations.existsLink).toHaveBeenCalledWith(1, 5, 70);
            expect(relations.createRelation).toHaveBeenCalledWith({
                relationTypeId: 1,
                fromNodeId: 5,
                toNodeId: 70,
                note: 'en anteckning',
                validFrom: '2026-01-01',
                validTo: null,
                createdBy: 7,
            });
            expect(result).toEqual(makeRelation());
        });


        /*
         Verifies the change log row of a new relation: it belongs to the structure of the
         first node, has no old value, and the new value has the code of the relation type and
         both nodes.
         */
        test('_TC418_createRelation_logsNewRelation', async () => {
            await service.createRelation(makeRequest());

            expect(changeLog.record).toHaveBeenCalledTimes(1);
            const entry = changeLog.record.mock.calls[0][0];
            expect(entry).toEqual({
                entityType: 'node_relation',
                entityId: 40,
                structureId: 10,
                action: 'create',
                oldValue: null,
                newValue: expect.any(String),
                comment: null,
                changedBy: 7,
            });
            expect(JSON.parse(entry.newValue)).toEqual({
                relationType: 'forvaras_i',
                fromNodeId: 5,
                toNodeId: 70,
                note: 'en anteckning',
                validFrom: '2026-01-01',
                validTo: null,
            });
        });


        /*
         Verifies that a node cannot have a relation to itself. The service stops before it
         looks anything up.
         */
        test('_TC419_createRelation_rejectsRelationToItself', async () => {
            const request = makeRequest({ toNodeId: 5 });

            await expect(service.createRelation(request)).rejects.toThrow(ValidationError);
            await expect(service.createRelation(request)).rejects.toThrow('A node cannot have a relation to itself');
            expect(nodes.findById).not.toHaveBeenCalled();
            expect(relations.createRelation).not.toHaveBeenCalled();
        });


        /*
         Verifies that both nodes must exist. The message says which one is missing.
         */
        test('_TC420_createRelation_rejectsMissingNodes', async () => {
            await expect(service.createRelation(makeRequest({ fromNodeId: 998 }))).rejects.toThrow(NotFoundError);
            await expect(service.createRelation(makeRequest({ fromNodeId: 998 }))).rejects.toThrow('Node 998 was not found');

            await expect(service.createRelation(makeRequest({ toNodeId: 999 }))).rejects.toThrow(NotFoundError);
            await expect(service.createRelation(makeRequest({ toNodeId: 999 }))).rejects.toThrow('Node 999 was not found');

            expect(relations.createRelation).not.toHaveBeenCalled();
        });


        /*
         Verifies that a relation type that does not exist (or is inactive) gives a
         ValidationError and nothing is saved.
         */
        test('_TC421_createRelation_rejectsUnknownRelationType', async () => {
            relationTypes.findActiveByCode.mockResolvedValue(undefined);
            const request = makeRequest({ relationTypeCode: 'okand' });

            await expect(service.createRelation(request)).rejects.toThrow(ValidationError);
            await expect(service.createRelation(request)).rejects.toThrow("Relation type 'okand' does not exist or is inactive");
            expect(relations.createRelation).not.toHaveBeenCalled();
        });


        /*
         Verifies that a missing structure for the other node gives a NotFoundError. Without
         it the service cannot know if the relation is allowed.
         */
        test('_TC422_createRelation_rejectsMissingStructure', async () => {
            structures.findById.mockResolvedValue(undefined);

            await expect(service.createRelation(makeRequest())).rejects.toThrow(NotFoundError);
            await expect(service.createRelation(makeRequest())).rejects.toThrow('Structure 20 was not found');
            expect(relationTypes.isAllowed).not.toHaveBeenCalled();
            expect(relations.createRelation).not.toHaveBeenCalled();
        });


        /*
         Verifies that a relation without a rule for it is refused, here "förvaras i" to a
         node that is not in a Förvaring. Nothing is saved or logged.
         */
        test('_TC423_createRelation_rejectsRelationThatRulesDoNotAllow', async () => {
            structures.findById.mockResolvedValue({ id: 20, structureType: 'klassificering' });
            relationTypes.isAllowed.mockResolvedValue(false);

            await expect(service.createRelation(makeRequest())).rejects.toThrow(ValidationError);
            await expect(service.createRelation(makeRequest())).rejects.toThrow(
                "Node 5 cannot have the relation 'förvaras i' to a node in a klassificering structure",
            );
            expect(relations.createRelation).not.toHaveBeenCalled();
            expect(changeLog.record).not.toHaveBeenCalled();
        });


        /*
         Verifies that the same relation cannot be created twice: ConflictError, and nothing
         is saved or logged.
         */
        test('_TC424_createRelation_rejectsDuplicateRelation', async () => {
            relations.existsLink.mockResolvedValue(true);

            await expect(service.createRelation(makeRequest())).rejects.toThrow(ConflictError);
            await expect(service.createRelation(makeRequest())).rejects.toThrow(
                "Node 5 already has the relation 'förvaras i' to node 70",
            );
            expect(relations.createRelation).not.toHaveBeenCalled();
            expect(changeLog.record).not.toHaveBeenCalled();
        });

    });



    describe('removeRelation', () => {

        /*
         Verifies that a relation can be removed from both ends: from the handlingstyp (5) and
         from the node where it is kept (70). Only the relation is deleted, and the answer is
         its id.
         */
        test('_TC425_removeRelation_worksFromBothEnds', async () => {
            await expect(service.removeRelation({ nodeId: 5, relationId: 40, removedBy: 7 })).resolves.toEqual({ id: 40 });
            await expect(service.removeRelation({ nodeId: 70, relationId: 40, removedBy: 7 })).resolves.toEqual({ id: 40 });

            expect(uow.run).toHaveBeenCalledTimes(2);
            expect(relations.findOne).toHaveBeenCalledWith(40);
            expect(relations.delete).toHaveBeenCalledTimes(2);
            expect(relations.delete).toHaveBeenCalledWith(40);
        });


        /*
         Verifies the change log row of a removed relation: the old value has what was removed
         and there is no new value. It belongs to the structure of the first node, also when
         the relation is removed from the other end. If the first node cannot be found, the
         structure is null.
         */
        test('_TC426_removeRelation_logsRemovedRelation', async () => {
            await service.removeRelation({ nodeId: 70, relationId: 40, removedBy: 7 });

            const entry = changeLog.record.mock.calls[0][0];
            expect(entry).toEqual({
                entityType: 'node_relation',
                entityId: 40,
                structureId: 10,
                action: 'delete',
                oldValue: expect.any(String),
                newValue: null,
                comment: null,
                changedBy: 7,
            });
            expect(JSON.parse(entry.oldValue)).toEqual({
                relationTypeId: 1,
                fromNodeId: 5,
                toNodeId: 70,
                note: 'en anteckning',
                validFrom: null,
                validTo: null,
            });

            nodes.findById.mockResolvedValue(undefined);
            await service.removeRelation({ nodeId: 5, relationId: 40, removedBy: null });
            expect(changeLog.record.mock.calls[1][0]).toMatchObject({ structureId: null, changedBy: null });
        });


        /*
         Verifies that a relation that does not exist, or that belongs to two other nodes,
         gives a NotFoundError. Nothing is deleted or logged.
         */
        test('_TC427_removeRelation_rejectsRelationOfOtherNodes', async () => {
            await expect(service.removeRelation({ nodeId: 6, relationId: 40, removedBy: 7 })).rejects.toThrow(NotFoundError);
            await expect(service.removeRelation({ nodeId: 6, relationId: 40, removedBy: 7 })).rejects.toThrow(
                'Relation 40 was not found on node 6',
            );

            relations.findOne.mockResolvedValue(undefined);
            await expect(service.removeRelation({ nodeId: 5, relationId: 99, removedBy: 7 })).rejects.toThrow(
                'Relation 99 was not found on node 5',
            );

            expect(relations.delete).not.toHaveBeenCalled();
            expect(changeLog.record).not.toHaveBeenCalled();
        });

    });


});
