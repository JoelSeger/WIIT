/**
 Unit tests for NodeEditService (services/nodeEditService.ts).
 The service gets a UnitOfWork and a NodePropertyService through the constructor, and the
 tests give it fakes for both: plain objects full of jest.fn(). The service does its work
 inside uow.run, which normally opens a transaction. Here run just calls the work right
 away with the fake repositories (nodes, nodeTypes and changeLog). Nothing here touches any db.
 The property fields are saved by NodePropertyService, which has its own tests. The service
 asks it for the values before and after the save (snapshotValues) to see what changed, so
 the tests decide what those two answers are.
 Covers editNode (only real changes are saved, the date and reference code checks, the
 property fields, the change log row and the check that nobody else changed the node) and
 publish UnpublishNode.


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
import { ConflictError, NotFoundError, ValidationError } from '../services/errorService';
import { NodeEditService, type NodeEditProperties } from '../services/nodeEditService';


/* setup for the tests */

const makeNode = (overrides: Partial<Node> = {}): Node => ({
    id: 5,
    structureId: 10,
    parentId: 2,
    nodeTypeId: 100,
    referenceCode: '1.2',
    previousReferenceCode: null,
    title: 'Hantera fakturor',
    sortOrder: 3,
    isPublished: false,
    externalId: null,
    validFrom: new Date('2026-01-01'),
    validTo: null,
    description: 'Beskrivning',
    portalUrl: null,
    sourceUpdatedAt: null,
    sourceUpdatedBy: null,
    ...overrides,
});

const FORM = { nodeId: 5, nodeTypeCode: 'process' };


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('NodeEditService', () => {
    let nodes: {
        findById: jest.Mock;
        updateAttributes: jest.Mock;
        existsReferenceCode: jest.Mock;
        setPublishedForBranch: jest.Mock;
    };
    let nodeTypes: { findOne: jest.Mock };
    let changeLog: { record: jest.Mock; recordMany: jest.Mock };
    let properties: { snapshotValues: jest.Mock; saveValuesInTransaction: jest.Mock; getForm: jest.Mock };
    let repos: { nodes: unknown; nodeTypes: unknown; changeLog: unknown };
    let uow: { run: jest.Mock };
    let service: NodeEditService;

    beforeEach(() => {
        nodes = {
            findById: jest.fn(),
            updateAttributes: jest.fn(),
            existsReferenceCode: jest.fn(),
            setPublishedForBranch: jest.fn(),
        };
        nodeTypes = { findOne: jest.fn() };
        changeLog = { record: jest.fn(), recordMany: jest.fn() };
        properties = { snapshotValues: jest.fn(), saveValuesInTransaction: jest.fn(), getForm: jest.fn() };

        nodes.findById.mockResolvedValue(makeNode());
        nodes.updateAttributes.mockResolvedValue(true);
        nodes.existsReferenceCode.mockResolvedValue(false);
        nodeTypes.findOne.mockResolvedValue({ id: 100, referenceCodeUniqueInStructure: true });
        properties.snapshotValues.mockResolvedValue({});
        properties.saveValuesInTransaction.mockResolvedValue(undefined);
        properties.getForm.mockResolvedValue(FORM);

        repos = { nodes, nodeTypes, changeLog };
        uow = { run: jest.fn(async (work: (r: typeof repos) => Promise<unknown>) => work(repos)) };

        service = new NodeEditService(uow as unknown as UnitOfWork, properties as unknown as NodeEditProperties);
    });



    describe('editNode - the columns of the node', () => {

        /*
         Verifies a normal edit: only the fields that are really different are saved. The
         description is sent too but is the same as before, so it is left out. After the save
         the fresh form is given back.
         */
        test('_TC428_editNode_savesOnlyChangedFields', async () => {
            const result = await service.editNode({
                nodeId: 5, title: 'Nytt namn', validTo: '2026-12-31', description: 'Beskrivning', updatedBy: 7,
            });

            expect(uow.run).toHaveBeenCalledTimes(1);
            expect(nodes.findById).toHaveBeenCalledWith(5);
            expect(nodes.updateAttributes).toHaveBeenCalledTimes(1);
            expect(nodes.updateAttributes).toHaveBeenCalledWith(5, { title: 'Nytt namn', validTo: '2026-12-31' }, 7, undefined);
            expect(properties.getForm).toHaveBeenCalledWith(5);
            expect(result).toBe(FORM);
        });


        /*
         Verifies that null clears a field that may be empty, and that it is saved as a real
         change.
         */
        test('_TC429_editNode_clearsFieldsSentAsNull', async () => {
            await service.editNode({ nodeId: 5, referenceCode: null, validFrom: null, description: null, updatedBy: 7 });

            expect(nodes.updateAttributes).toHaveBeenCalledWith(
                5, { referenceCode: null, validFrom: null, description: null }, 7, undefined,
            );
        });


        /*
         Verifies that nothing is saved or logged when the values sent are the ones the node
         already has. The stored date is a Date and the sent one is text, they still count as
         the same day. The form is given back anyway.
         */
        test('_TC430_editNode_doesNothingWhenNothingChanged', async () => {
            const result = await service.editNode({
                nodeId: 5, title: 'Hantera fakturor', referenceCode: '1.2', previousReferenceCode: null,
                validFrom: '2026-01-01', validTo: null, updatedBy: 7,
            });

            /* a stored date can also be text with a time after it */
            nodes.findById.mockResolvedValue(makeNode({ validFrom: '2026-01-01 00:00:00' as unknown as Date }));
            await service.editNode({ nodeId: 5, validFrom: '2026-01-01', updatedBy: 7 });

            expect(nodes.updateAttributes).not.toHaveBeenCalled();
            expect(changeLog.record).not.toHaveBeenCalled();
            expect(result).toBe(FORM);
        });


        /*
         Verifies that editing a node that does not exist gives a NotFoundError and that
         nothing is saved.
         */
        test('_TC431_editNode_rejectsMissingNode', async () => {
            nodes.findById.mockResolvedValue(undefined);

            await expect(service.editNode({ nodeId: 99, title: 'X', updatedBy: 7 })).rejects.toThrow(NotFoundError);
            await expect(service.editNode({ nodeId: 99, title: 'X', updatedBy: 7 })).rejects.toThrow('Node 99 was not found');
            expect(properties.saveValuesInTransaction).not.toHaveBeenCalled();
            expect(nodes.updateAttributes).not.toHaveBeenCalled();
            expect(properties.getForm).not.toHaveBeenCalled();
        });

    });



    describe('editNode - checks', () => {

        /*
         Verifies that the dates are checked together with what is already stored: only one of
         them is sent, but it does not fit with the other one, which is in the db. It works in
         both directions.
         */
        test('_TC432_editNode_rejectsDatesInWrongOrder', async () => {
            await expect(service.editNode({ nodeId: 5, validTo: '2025-12-31', updatedBy: 7 })).rejects.toThrow(ValidationError);
            await expect(service.editNode({ nodeId: 5, validTo: '2025-12-31', updatedBy: 7 })).rejects.toThrow(
                'validFrom must be before validTo',
            );

            nodes.findById.mockResolvedValue(makeNode({ validTo: new Date('2026-06-30') }));
            await expect(service.editNode({ nodeId: 5, validFrom: '2026-07-01', updatedBy: 7 })).rejects.toThrow(
                'validFrom must be before validTo',
            );

            expect(nodes.updateAttributes).not.toHaveBeenCalled();
        });


        /*
         Verifies the dates that are ok: the same day for both, and an earlier validTo when
         validFrom is cleared in the same edit.
         */
        test('_TC433_editNode_acceptsSameDayAndClearedStartDate', async () => {
            await service.editNode({ nodeId: 5, validTo: '2026-01-01', updatedBy: 7 });
            await service.editNode({ nodeId: 5, validFrom: null, validTo: '2025-12-31', updatedBy: 7 });

            expect(nodes.updateAttributes).toHaveBeenNthCalledWith(1, 5, { validTo: '2026-01-01' }, 7, undefined);
            expect(nodes.updateAttributes).toHaveBeenNthCalledWith(2, 5, { validFrom: null, validTo: '2025-12-31' }, 7, undefined);
        });


        /*
         Verifies that a reference code that another node in the same structure already has
         gives a ConflictError. The node type here needs a code that is unique in the whole
         structure, so no parent is sent to the search (undefined). The node itself (5) is left
         out of that check.
         */
        test('_TC434_editNode_rejectsReferenceCodeThatIsTaken', async () => {
            nodes.existsReferenceCode.mockResolvedValue(true);

            await expect(service.editNode({ nodeId: 5, referenceCode: '1.3', updatedBy: 7 })).rejects.toThrow(ConflictError);
            await expect(service.editNode({ nodeId: 5, referenceCode: '1.3', updatedBy: 7 })).rejects.toThrow(
                "A node with reference code '1.3' already exists in this structure",
            );
            expect(nodes.existsReferenceCode).toHaveBeenCalledWith(10, '1.3', undefined, 5);
            expect(nodes.updateAttributes).not.toHaveBeenCalled();
        });


        /*
         Verifies that the reference code is not checked when it stays the same or is cleared,
         since it cannot clash with another node then.
         */
        test('_TC435_editNode_skipsReferenceCodeCheckWhenNotNeeded', async () => {
            await service.editNode({ nodeId: 5, title: 'Nytt namn', referenceCode: '1.2', updatedBy: 7 });
            await service.editNode({ nodeId: 5, referenceCode: null, updatedBy: 7 });

            expect(nodes.existsReferenceCode).not.toHaveBeenCalled();
            expect(nodes.updateAttributes).toHaveBeenCalledTimes(2);
        });


        /*
         Verifies that an edit is refused when someone else changed the node after the form
         was opened. The row version from the form is used for that, and when it does not match
         anymore no row is updated. We get a ConflictError and nothing is logged.
         */
        test('_TC436_editNode_rejectsNodeChangedBySomeoneElse', async () => {
            nodes.updateAttributes.mockResolvedValue(false);
            const expectedRowVersion = Buffer.from([1, 2, 3]);
            const request = { nodeId: 5, title: 'Nytt namn', expectedRowVersion, updatedBy: 7 };

            await expect(service.editNode(request)).rejects.toThrow(ConflictError);
            await expect(service.editNode(request)).rejects.toThrow(
                'The node was changed by someone else. Reload it and try again',
            );
            expect(nodes.updateAttributes).toHaveBeenCalledWith(5, { title: 'Nytt namn' }, 7, expectedRowVersion);
            expect(changeLog.record).not.toHaveBeenCalled();
            expect(properties.getForm).not.toHaveBeenCalled();
        });

    });



    describe('editNode - property fields and change log', () => {

        /*
         Verifies that the property fields are saved with the same repositories as the rest, so
         in the same transaction, and with requireAll = false (an edit does not need to send
         every required field). The values are read before and after the save, and a field that
         is sent twice is only asked for once.
         */
        test('_TC437_editNode_savesPropertiesInSameTransaction', async () => {
            const inputs = [
                { key: 'sekretess', value: 'Ja' },
                { key: 'lagrum', value: 'A', rowIndex: 0 },
                { key: 'lagrum', value: 'B', rowIndex: 1 },
            ];

            await service.editNode({ nodeId: 5, properties: inputs, updatedBy: 7 });

            expect(properties.saveValuesInTransaction).toHaveBeenCalledWith(repos, makeNode(), inputs, 7, false);
            expect(properties.saveValuesInTransaction.mock.calls[0][0]).toBe(repos);
            expect(properties.snapshotValues).toHaveBeenCalledTimes(2);
            expect(properties.snapshotValues).toHaveBeenCalledWith(repos, makeNode(), ['sekretess', 'lagrum']);

            const [before, after] = properties.snapshotValues.mock.invocationCallOrder;
            const save = properties.saveValuesInTransaction.mock.invocationCallOrder[0]!;
            expect(before).toBeLessThan(save);
            expect(save).toBeLessThan(after!);
        });


        /*
         Verifies an edit where only a property field changed: the node has no changes of its
         own, but it is still updated so it gets a new date and user.
         */
        test('_TC438_editNode_updatesNodeWhenOnlyPropertyChanged', async () => {
            properties.snapshotValues
                .mockResolvedValueOnce({ sekretess: [{ value: 'Nej' }] })
                .mockResolvedValueOnce({ sekretess: [{ value: 'Ja' }] });

            await service.editNode({ nodeId: 5, properties: [{ key: 'sekretess', value: 'Ja' }], updatedBy: 7 });

            expect(nodes.updateAttributes).toHaveBeenCalledWith(5, {}, 7, undefined);
            expect(changeLog.record).toHaveBeenCalledTimes(1);
        });


        /*
         Verifies the change log row: it has the old and the new value of everything that
         really changed, and nothing else. The field "lagrum" was sent but has the same value
         as before, so it is not in the log.
         */
        test('_TC439_editNode_logsOnlyWhatChanged', async () => {
            properties.snapshotValues
                .mockResolvedValueOnce({ sekretess: [{ value: 'Nej' }], lagrum: [{ value: 'A' }] })
                .mockResolvedValueOnce({ sekretess: [{ value: 'Ja' }], lagrum: [{ value: 'A' }] });

            await service.editNode({
                nodeId: 5,
                title: 'Nytt namn',
                validFrom: '2026-02-01',
                properties: [{ key: 'sekretess', value: 'Ja' }, { key: 'lagrum', value: 'A' }],
                updatedBy: 7,
            });

            expect(changeLog.record).toHaveBeenCalledTimes(1);
            const entry = changeLog.record.mock.calls[0][0];
            expect(entry).toEqual({
                entityType: 'node',
                entityId: 5,
                structureId: 10,
                action: 'update',
                oldValue: expect.any(String),
                newValue: expect.any(String),
                comment: null,
                changedBy: 7,
            });
            expect(JSON.parse(entry.oldValue)).toEqual({
                title: 'Hantera fakturor', validFrom: '2026-01-01', properties: { sekretess: [{ value: 'Nej' }] },
            });
            expect(JSON.parse(entry.newValue)).toEqual({
                title: 'Nytt namn', validFrom: '2026-02-01', properties: { sekretess: [{ value: 'Ja' }] },
            });
        });


        /*
         Verifies that a property value that is not valid stops the whole edit with that same
         error. The node is not updated and nothing is logged, and in the real db the
         transaction takes back what was already saved.
         */
        test('_TC440_editNode_passesPropertyErrorOn', async () => {
            const error = new ValidationError("Field 'Sekretess' is not valid");
            properties.saveValuesInTransaction.mockRejectedValue(error);

            await expect(service.editNode({
                nodeId: 5, title: 'Nytt namn', properties: [{ key: 'sekretess', value: 'Kanske' }], updatedBy: 7,
            })).rejects.toBe(error);

            expect(nodes.updateAttributes).not.toHaveBeenCalled();
            expect(changeLog.record).not.toHaveBeenCalled();
        });

    });



    describe('publishUnpublishNode', () => {

        /*
         Verifies publishing a node: the node and everything below it get the new state (F1.4.3).
         Here node 5 and node 6 below it are changed, so both get a row in the change log and
         changedCount is 2. The log says 'publish', and the old and new value are JSON objects,
         since the CHECK on change_log does not accept a plain true or false.
         */
        test('_TC441_publishUnpublishNode_logsPublish', async () => {
            nodes.setPublishedForBranch.mockResolvedValue([5, 6]);

            const result = await service.publishUnpublishNode(5, true, 7);

            expect(uow.run).toHaveBeenCalledTimes(1);
            expect(nodes.findById).toHaveBeenCalledWith(5);
            expect(nodes.setPublishedForBranch).toHaveBeenCalledWith(5, true);

            const row = {
                entityType: 'node',
                structureId: 10,
                action: 'publish',
                oldValue: '{"isPublished":false}',
                newValue: '{"isPublished":true}',
                comment: 'Changed the published status',
                changedBy: 7,
            };
            expect(changeLog.recordMany).toHaveBeenCalledTimes(1);
            expect(changeLog.recordMany).toHaveBeenCalledWith([{ ...row, entityId: 5 }, { ...row, entityId: 6 }]);
            expect(result).toEqual({ ...makeNode({ isPublished: true }), changedCount: 2 });
        });


        /*
         Verifies the other direction: a published node becomes unpublished, and the change log
         says 'unpublish' with the values the other way around. Without a logged-in user the
         row has null as changedBy.
         */
        test('_TC442_publishUnpublishNode_logsUnpublish', async () => {
            nodes.findById.mockResolvedValue(makeNode({ isPublished: true }));
            nodes.setPublishedForBranch.mockResolvedValue([5]);

            const result = await service.publishUnpublishNode(5, false, null);

            expect(nodes.setPublishedForBranch).toHaveBeenCalledWith(5, false);
            expect(changeLog.recordMany).toHaveBeenCalledWith([expect.objectContaining({
                entityId: 5, action: 'unpublish', oldValue: '{"isPublished":true}', newValue: '{"isPublished":false}', changedBy: null,
            })]);
            expect(result.isPublished).toBe(false);
            expect(result.changedCount).toBe(1);
        });


        /*
         Verifies that a node that does not exist gives a NotFoundError, and that nothing is
         saved or logged.
         */
        test('_TC443_publishUnpublishNode_rejectsMissingNode', async () =>{
            nodes.findById.mockResolvedValue(undefined);

            await expect(service.publishUnpublishNode(99, true, 7)).rejects.toThrow(NotFoundError);
            expect(nodes.setPublishedForBranch).not.toHaveBeenCalled();
            expect(changeLog.recordMany).not.toHaveBeenCalled();
        });

    });


});
