/**
 Unit tests for NodeDeleteService (services/nodeDeleteService.ts).
 The service gets its repositories from a UnitOfWork. The test gives it a fake one:
 uow.run, which normally opens a transaction, just runs the work right away with plain
 objects full of jest.fn() (nodes, nodeActivities, nodeRelations and changeLog).
 Nothing here touches any db.
 Covers deleteNode from start to end: a missing node, a node with children, a node that is
 still used by an activity, a delete that removes nothing, the normal delete with its
 change log row, and how database errors are turned into answers (a foreign key error
 becomes a 409, anything else is passed on).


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
import { ConflictError, NotFoundError } from '../services/errorService';
import { NodeDeleteService } from '../services/nodeDeleteService';


/* setup for the tests */

const makeNode = (overrides: Partial<Node> = {}): Node => ({
    id: 5,
    structureId: 10,
    parentId: 2,
    nodeTypeId: 100,
    referenceCode:'1.2',
    previousReferenceCode: null,
    title: 'Hantera fakturor',
    sortOrder:3,

    isPublished: false,
    externalId: null,
    validFrom: null,
    validTo: null,

    description:'Beskrivning',
    portalUrl: null,
    sourceUpdatedAt: null,
    sourceUpdatedBy: null,
    ...overrides,
});

const makeRelation = (overrides: Partial<NodeRelation> = {}): NodeRelation =>({
    id: 40,
    relationTypeId: 1,
    fromNodeId: 5,
    toNodeId: 70,
    validFrom: null,
    validTo: null,
    note: 'en anteckning',
    createdAt: new Date('2026-01-01'),
    createdBy: 3,
    ...overrides,
});


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('NodeDeleteService', () =>{
    let nodes: { findById: jest.Mock; hasChildren: jest.Mock; delete: jest.Mock };
    let activities: { deleteByNodeId: jest.Mock; isReferenced: jest.Mock };
    let relations: { deleteByNodeId: jest.Mock };
    let changeLog: { record: jest.Mock };
    let uow: { run: jest.Mock };
    let service: NodeDeleteService;

    beforeEach(() =>{
        nodes = { findById: jest.fn(), hasChildren: jest.fn(), delete: jest.fn() };
        activities = { deleteByNodeId: jest.fn(), isReferenced: jest.fn() };
        relations = { deleteByNodeId: jest.fn() };
        changeLog = { record: jest.fn() };

        nodes.findById.mockResolvedValue(makeNode());
        nodes.hasChildren.mockResolvedValue(false);
        nodes.delete.mockResolvedValue(true);
        activities.deleteByNodeId.mockResolvedValue(undefined);
        activities.isReferenced.mockResolvedValue(false);
        relations.deleteByNodeId.mockResolvedValue([]);
        changeLog.record.mockResolvedValue(undefined);

        const repos ={nodes, nodeActivities: activities, nodeRelations: relations, changeLog};
        uow = { run: jest.fn(async (work: (r: typeof repos) => Promise<unknown>) => work(repos))};

        service= new NodeDeleteService(uow as unknown as UnitOfWork);

    });



    describe('deleteNode - normal delete', () =>{

        /*
         Verifies the normal delete: everything happens in one uow.run, the node's activities
         and relations are removed first, then the activity check, then the node itself, and
         the answer is just id, structureId and title (the node no longer exists).
         */
        test('_TC400_deleteNode_deletesNodeAndReturnsSummary', async () =>{
            const result = await service.deleteNode({ nodeId: 5, deletedBy: 7 });

            expect(uow.run).toHaveBeenCalledTimes(1);
            expect(nodes.findById).toHaveBeenCalledWith(5);
            expect(nodes.hasChildren).toHaveBeenCalledWith(5);
            expect(activities.deleteByNodeId).toHaveBeenCalledWith(5);
            expect(relations.deleteByNodeId).toHaveBeenCalledWith(5);
            expect(nodes.delete).toHaveBeenCalledWith(5);

            const order = [activities.deleteByNodeId, relations.deleteByNodeId, activities.isReferenced, nodes.delete]
                .map((m) => m.mock.invocationCallOrder[0]);

            expect(order).toEqual([...order].sort((a, b) => a - b));
            expect(result).toEqual({ id: 5, structureId: 10, title: 'Hantera fakturor' });

        });


        /*
         Verifies the change log row: action 'delete' on the node, with the node's old values
         and the relations that were removed (only id, type and both ends, not their other
         columns), newValue and comment null, and the user who deleted it. A delete without a
         known user is logged with changedBy null.
         */
        test('_TC401_deleteNode_logsDeletedNodeInChangeLog', async () =>{
            relations.deleteByNodeId.mockResolvedValue([
                makeRelation(),
                makeRelation({ id: 41, relationTypeId: 2, fromNodeId: 80,toNodeId: 5 }),

            ]);

            await service.deleteNode({ nodeId: 5, deletedBy: 7 });
            expect(changeLog.record).toHaveBeenCalledTimes(1);

            const entry = changeLog.record.mock.calls[0][0];
            expect(entry).toEqual({
                entityId: 5,
                entityType: 'node',
                structureId:10,
                action: 'delete',
                oldValue: expect.any(String),
                newValue: null,
                comment: null ,
                changedBy: 7,
            });

            expect(JSON.parse(entry.oldValue)).toEqual({
                parentId: 2,
                nodeTypeId: 100,
                referenceCode: '1.2',
                previousReferenceCode: null,
                title: 'Hantera fakturor',

                sortOrder: 3,
                isPublished: false,
                validFrom:null,
                validTo: null,
                description: 'Beskrivning',

                removedRelations:[
                    {id: 40, relationTypeId: 1, fromNodeId: 5, toNodeId: 70},
                    {id: 41, relationTypeId: 2, fromNodeId: 80, toNodeId: 5},
                ],

            });

            await service.deleteNode({ nodeId: 5,deletedBy: null });
            expect(changeLog.record.mock.calls[1][0].changedBy).toBeNull();
        });


    });



    describe('deleteNode - refused deletes', () =>{

        /*
         Verifies that deleting a node that does not exist gives a NotFoundError, and that
         nothing is removed or logged.
         */
        test('_TC402_deleteNode_rejectsMissingNode', async () =>{
            nodes.findById.mockResolvedValue(undefined);

            await expect(service.deleteNode({ nodeId: 99, deletedBy: 7 })).rejects.toThrow(NotFoundError);
            await expect(service.deleteNode({ nodeId: 99, deletedBy: 7 })).rejects.toThrow('Node 99 was not found');

            expect(activities.deleteByNodeId).not.toHaveBeenCalled();
            expect(nodes.delete).not.toHaveBeenCalled();
            expect(changeLog.record).not.toHaveBeenCalled();

        });



        /*
         Verifies that a node with children cannot be deleted: ConflictError (409) before
         anything is removed, so its activities and relations are left alone too.
         */
        test('_TC403_deleteNode_rejectsNodeWithChildren', async () =>{
            nodes.hasChildren.mockResolvedValue(true);

            await expect(service.deleteNode({ nodeId: 5, deletedBy: 7 })).rejects.toThrow(ConflictError);
            await expect(service.deleteNode({ nodeId: 5, deletedBy: 7 })).rejects.toThrow(
                'The node has children and cannot be deleted. Delete or move the children first',

                );
            expect(activities.deleteByNodeId).not.toHaveBeenCalled();
            expect(relations.deleteByNodeId).not.toHaveBeenCalled();
            expect(nodes.delete).not.toHaveBeenCalled();
            expect(changeLog.record).not.toHaveBeenCalled();

        });


        /*
         Verifies that a node another activity still points at (as strukturenhet or
         handlingstyp) cannot be deleted: ConflictError, the node is not deleted and nothing
         is logged. Its own activities and relations were already removed at that point; in
         the real db the transaction puts them back, here we only check the node stays.
         */
        test('_TC404_deleteNode_rejectsNodeUsedByActivity', async () =>{
            activities.isReferenced.mockResolvedValue(true);

            await expect(service.deleteNode({ nodeId: 5, deletedBy: 7 })).rejects.toThrow(
                'The node is used by an activity (as strukturenhet or handlingstyp) and cannot be deleted',
            );
            expect(activities.isReferenced).toHaveBeenCalledWith(5);
            expect(nodes.delete).not.toHaveBeenCalled();
            expect(changeLog.record).not.toHaveBeenCalled();

        });



        /*
         Verifies that if the node is gone by the time it is deleted (someone else deleted it
         in between), the answer is NotFoundError and no change log row is written.
         */
        test('_TC405_deleteNode_notFoundWhenNothingWasDeleted', async () =>{

            nodes.delete.mockResolvedValue(false);
            await expect(service.deleteNode({nodeId: 5, deletedBy: 7})).rejects.toThrow('Node 5 was not found');
            expect(changeLog.record).not.toHaveBeenCalled();
        });


    });



    describe('deleteNode - database errors', () =>{

        /*
         Verifies that a foreign key error from the database (someone added a child or a
         reference between the checks and the delete) becomes a ConflictError "still in use".
         Both the SQL Server error number 547 and the SQLite error code are recognised.
         */
        test('_TC406_deleteNode_turnsForeignKeyErrorIntoConflict', async () =>{
            nodes.delete.mockRejectedValueOnce(Object.assign(new Error('FK'), { number: 547 }));
            await expect(service.deleteNode({ nodeId: 5, deletedBy: 7 })).rejects.toThrow(ConflictError);

            nodes.delete.mockRejectedValueOnce(Object.assign(new Error('FK'), {code: 'SQLITE_CONSTRAINT_FOREIGNKEY'}));
            await expect(service.deleteNode({ nodeId: 5, deletedBy: 7 })).rejects.toThrow(
                'The node is still in use and cannot be deleted',
            );

            expect(changeLog.record).not.toHaveBeenCalled();
        });


        /*
         Verifies that any other error is passed on unchanged (the same error object), so it
         ends up as a 500 and is not hidden behind a 409.
         */
        test('_TC407_deleteNode_passesOtherErrorsOn', async () =>{
            const error = new Error('connection lost');
            nodes.delete.mockRejectedValue(error);

            await expect(service.deleteNode({nodeId: 5, deletedBy:7})).rejects.toBe(error);
        });


    });


});
