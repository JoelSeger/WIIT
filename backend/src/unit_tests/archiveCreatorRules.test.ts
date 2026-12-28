
/**
 * Unit tests for the pure rules of the arkivbildare page (services/archiveCreatorRules.ts).
 * The lookups the rules need are passed in as jest.fn(), so nothing touches a database.
 * Test Naming Convention: _TCnnn_<function>_<description>. Test ids are permanent.
 */

import type { ArchiveCreator } from '../models/archive/archiveCreator';
import { ConflictError, NotFoundError, ValidationError } from '../services/errorService';
import {
    assertNameFree, assertValidParent, assertYearRange, cleanText, normalizeName,
    planColumnChanges, storedColumns, wantedColumns, yearsAfter,
} from '../services/archiveCreatorRules';

const creator = (o: Partial<ArchiveCreator> = {}): ArchiveCreator =>
    ({
        id: 1,
        name: 'Malmö universitet',
        creatorType: 'corporate',
        isPublished: false,
        ...o,
    });

const lookup = (...list: ArchiveCreator[]) => ({
    findById: jest.fn(async (id: number) => list.find((c) => c.id === id)),
});

describe('archiveCreatorRules', () => {

    // Text is trimmed; missing or blank text becomes null
    test('_TC519_cleanText_trimsAndTurnsBlankIntoNull', () => {
        expect(cleanText('  a ')).toBe('a');

        for (const v of ['   ', '', null, undefined]) {
            expect(cleanText(v)).toBeNull();
        }
    });

    // Open-ended and equal years are accepted
    test('_TC520_assertYearRange_acceptsValidAndOpenRanges', () => {
        for (const [s, e] of [
            [2000, 2001],
            [2000, 2000],
            [null, 2000],
            [2000, null],
            [undefined, undefined],
        ] as const) {
            expect(() => assertYearRange(s, e)).not.toThrow();
        }
    });

    // Start year after end year is refused
    test('_TC521_assertYearRange_refusesStartAfterEnd', () => {
        expect(() => assertYearRange(2002, 2001)).toThrow(ValidationError);
    });

    // A creator cannot be its own parent
    test('_TC522_assertValidParent_refusesSelf', async () => {
        const l = lookup();

        await expect(assertValidParent(l, 1, 1))
            .rejects.toThrow('cannot be its own parent');

        expect(l.findById).not.toHaveBeenCalled();
    });

    // The parent must exist
    test('_TC523_assertValidParent_refusesMissingParent', async () => {
        const l = lookup();

        await expect(assertValidParent(l, null, 9))
            .rejects.toThrow(NotFoundError);

        expect(l.findById).toHaveBeenCalledWith(9);
    });

    // A parent that is already below this creator would make a loop
    test('_TC524_assertValidParent_refusesLoopThroughSelf', async () => {
        const l = lookup(
            creator({ id: 3, parentId: 2 }),
            creator({ id: 2, parentId: 1 }),
        );

        await expect(assertValidParent(l, 1, 3))
            .rejects.toThrow('already below this one');
    });

    // An old loop that does not include this creator must not hang the check
    test('_TC525_assertValidParent_stopsOnForeignLoop', async () => {
        const l = lookup(
            creator({ id: 2, parentId: 3 }),
            creator({ id: 3, parentId: 2 }),
        );

        await expect(assertValidParent(l, 1, 2))
            .resolves.toBeUndefined();
    });

    // A normal chain is accepted, also while creating (selfId null)
    test('_TC526_assertValidParent_acceptsNormalChain', async () => {
        const l = lookup(
            creator({ id: 2, parentId: 3 }),
            creator({ id: 3, parentId: null }),
        );

        await expect(assertValidParent(l, null, 2))
            .resolves.toBeUndefined();
    });

    // Names are compared without case or extra spaces
    test('_TC527_normalizeName_ignoresCaseAndSpaces', () => {
        expect(normalizeName('  MALMÖ   Universitet '))
            .toBe('malmö universitet');
    });

    // Same name under the same parent is a conflict at the top level
    test('_TC528_assertNameFree_refusesSameNameAtTopLevel', async () => {
        const l = {
            findSiblings: jest.fn(async () => [
                { id: 2, name: 'Arkiv A' },
            ]),
        };

        await expect(assertNameFree(l, ' arkiv  a', null, null))
            .rejects.toThrow('at the top level');

        await expect(assertNameFree(l, 'Arkiv A', null, null))
            .rejects.toThrow(ConflictError);
    });

    // Same name under the same parent is a conflict
    test('_TC529_assertNameFree_refusesSameNameUnderSameParent', async () => {
        const l = {
            findSiblings: jest.fn(async () => [
                { id: 2, name: 'Arkiv A' },
            ]),
        };

        await expect(assertNameFree(l, 'Arkiv A', 5, null))
            .rejects.toThrow('under the same parent');

        await expect(assertNameFree(l, 'Arkiv A', 5, null))
            .rejects.toThrow(ConflictError);
    });

    // A creator does not conflict with itself
    test('_TC530_assertNameFree_ignoresSelfAndOtherNames', async () => {
        const l = {
            findSiblings: jest.fn(async () => [
                { id: 2, name: 'Arkiv A' },
            ]),
        };

        await expect(assertNameFree(l, 'Arkiv A', null, 2))
            .resolves.toBeUndefined();

        await expect(assertNameFree(l, 'Arkiv B', null, null))
            .resolves.toBeUndefined();
    });

    // A name that is unique among siblings is accepted
    test('_TC531_assertNameFree_acceptsUniqueName', async () => {
        const l = {
            findSiblings: jest.fn(async () => [
                { id: 3, name: 'Other' },
            ]),
        };

        await expect(assertNameFree(l, 'Research', null, null))
            .resolves.toBeUndefined();
    });

    // The same name under another parent is allowed
    // The same name under another parent is allowed
    test('_TC532_assertNameFree_acceptsSameNameUnderDifferentParent', async () => {
        const l = {
            findSiblings: jest.fn(async (parentId: number | null) =>
                parentId === 12 ? [] : [{ id: 3, name: 'Research' }]
            ),
        };

        await expect(assertNameFree(l, 'Research', 12, null))
            .resolves.toBeUndefined();

        expect(l.findSiblings).toHaveBeenCalledWith(12);
    });

    // Stored values get one form: booleans and null
    test('_TC533_storedColumns_normalizesDatabaseValues', () => {
        expect(storedColumns(creator({ isPublished: null }))).toEqual({
            name: 'Malmö universitet',
            creatorType: 'corporate',
            isPublished: false,
            isUnderWork: false,
            parentId: null,
            startYear: null,
            endYear: null,
            description: null,
            externalId: null,
        });
    });

    // Only sent keys are returned, text cleaned
    test('_TC534_wantedColumns_returnsOnlySentKeysCleaned', () => {
        expect(wantedColumns({})).toEqual({});

        expect(wantedColumns({
            name: ' N ',
            creatorType: 'person',
            isPublished: true,
            isUnderWork: true,
            parentId: null,
            startYear: 1,
            endYear: 2,
            description: '  ',
            externalId: ' x ',
        })).toEqual({
            name: 'N',
            creatorType: 'person',
            isPublished: true,
            isUnderWork: true,
            parentId: null,
            startYear: 1,
            endYear: 2,
            description: null,
            externalId: 'x',
        });
    });

    // A blank name is refused
    test('_TC535_wantedColumns_refusesBlankName', () => {
        expect(() => wantedColumns({ name: '  ' }))
            .toThrow(ValidationError);
    });

    // Unchanged columns are not part of the change
    test('_TC536_planColumnChanges_keepsOnlyRealChanges', () => {
        expect(
            planColumnChanges(
                creator({ startYear: 1998 }),
                { name: ' Malmö universitet ', startYear: 2000 },
            ),
        ).toEqual({
            changes: { startYear: 2000 },
            oldValues: { startYear: 1998 },
            newValues: { startYear: 2000 },
        });
    });

    // Multiple changed columns are returned with their old and new values
    test('_TC537_planColumnChanges_returnsMultipleChangedColumns', () => {
        const result = planColumnChanges(
            creator({
                name: 'Research',
                description: 'Description',
                endYear: 2020,
            }),
            {
                name: 'New name',
                description: 'Description',
                endYear: null,
            },
        );

        expect(result).toEqual({
            changes: {
                name: 'New name',
                endYear: null,
            },
            oldValues: {
                name: 'Research',
                endYear: 2020,
            },
            newValues: {
                name: 'New name',
                endYear: null,
            },
        });
    });

    // No changes should produce an empty plan
    test('_TC538_planColumnChanges_returnsEmptyPlanWhenNothingChanges', () => {
        expect(
            planColumnChanges(
                creator(),
                {
                    name: 'Malmö universitet',
                    isPublished: false,
                },
            ),
        ).toEqual({
            changes: {},
            oldValues: {},
            newValues: {},
        });
    });

    // Years after the change mix sent and stored values
    test('_TC539_yearsAfter_mergesStoredAndSent', () => {
        const c = creator({
            startYear: 1990,
            endYear: 2000,
        });

        expect(yearsAfter(c, { endYear: null }))
            .toEqual([1990, null]);

        expect(yearsAfter(c, { startYear: 1995 }))
            .toEqual([1995, 2000]);

        expect(yearsAfter(creator(), {}))
            .toEqual([null, null]);
    });
});