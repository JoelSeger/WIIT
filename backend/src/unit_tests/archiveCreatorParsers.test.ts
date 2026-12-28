/**
 * Unit tests for the request parsers (controllers/archiveCreatorParsers.ts).
 * Pure functions.
 * Test Naming Convention: _TCnnn_<function>_<description>.
 * Test ids are permanent.
 */
import {
    parseArchiveCreatorId,
    parseArchiveCreatorInput,
    parseCreateArchiveCreatorBody,
    parseEditArchiveCreatorBody,
} from '../controllers/archiveCreatorParsers';
import { ValidationError } from '../services/errorService';

const refused = (body: unknown, message: string) => {
    expect(() => parseArchiveCreatorInput(body)).toThrow(ValidationError);
    expect(() => parseArchiveCreatorInput(body)).toThrow(message);
};

describe('archiveCreatorParsers', () => {
    // The body must be an object.
    test('_TC440_parseInput_refusesNonObjectBody', () => {
        for (const body of [null, undefined, 'x', 1, []]) {
            refused(body, 'data is required');
        }
    });

    // Name must be non-empty text of at most 500 characters.
    test('_TC441_parseInput_validatesName', () => {
        for (const name of [null, 5, '  ']) {
            refused({ name }, 'name cannot be empty');
        }

        refused({ name: 'a'.repeat(501) }, 'at most 500');

        expect(parseArchiveCreatorInput({ name: 'a'.repeat(500) }).name)
            .toHaveLength(500);

        // The original name is preserved; trimming is only used for validation.
        expect(parseArchiveCreatorInput({ name: ' Research ' }).name)
            .toBe(' Research ');
    });

    // Flags must be real booleans.
    test('_TC442_parseInput_validatesFlags', () => {
        refused({ isPublished: 'true' }, 'isPublished');
        refused({ isUnderWork: 1 }, 'isUnderWork');

        expect(parseArchiveCreatorInput({
            isPublished: true,
            isUnderWork: false,
        })).toEqual({
            isPublished: true,
            isUnderWork: false,
        });
    });

    // parentId is a positive integer or null.
    test('_TC443_parseInput_validatesParentId', () => {
        for (const parentId of [0, -1, 1.5, '2']) {
            refused({ parentId }, 'parentId');
        }

        expect(parseArchiveCreatorInput({ parentId: null }))
            .toEqual({ parentId: null });

        expect(parseArchiveCreatorInput({ parentId: 2 }))
            .toEqual({ parentId: 2 });
    });

    // Years are integers 1-9999 or null.
    test('_TC444_parseInput_validatesYears', () => {
        for (const value of [0, -1, 10000, 1.5, '2000']) {
            refused({ startYear: value }, 'startYear');
            refused({ endYear: value }, 'endYear');
        }

        expect(parseArchiveCreatorInput({
            startYear: 1,
            endYear: 9999,
        })).toEqual({
            startYear: 1,
            endYear: 9999,
        });

        expect(parseArchiveCreatorInput({
            startYear: null,
        })).toEqual({ startYear: null });

        expect(parseArchiveCreatorInput({
            endYear: null,
        })).toEqual({ endYear: null });
    });

    // Description must be a string or null and cannot exceed 100000 characters.
    test('_TC445_parseInput_validatesDescription', () => {
        refused({ description: 5 }, 'must be a string');

        refused({
            description: 'x'.repeat(100001),
        }, '100000');

        expect(parseArchiveCreatorInput({
            description: ' d ',
        })).toEqual({
            description: 'd',
        });

        expect(parseArchiveCreatorInput({
            description: null,
        })).toEqual({
            description: null,
        });

        expect(parseArchiveCreatorInput({
            description: 'x'.repeat(100000),
        }).description).toHaveLength(100000);
    });

    // creatorType and externalId from the page are ignored.
    test('_TC446_parseInput_ignoresForbiddenKeys', () => {
        expect(parseArchiveCreatorInput({
            creatorType: 'person',
            externalId: 'external-123',
        })).toEqual({});
    });

    // Fields must be a list of entries with a valid key.
    test('_TC447_parseInput_validatesFieldListAndKeys', () => {
        refused({ fields: {} }, 'fields must be a list');

        for (const item of [null, {}, { key: 1 }, { key: ' ' }]) {
            refused({ fields: [item] }, 'fields[0].key');
        }

        expect(parseArchiveCreatorInput({
            fields: null,
        })).toEqual({});
    });

    // Each property of a field entry is type checked.
    test('_TC448_parseInput_validatesFieldEntryTypes', () => {
        refused({
            fields: [{ key: 'a', value: {} }],
        }, 'value must be');

        refused({
            fields: [{ key: 'a', rowIndex: -1 }],
        }, 'rowIndex');

        refused({
            fields: [{ key: 'a', rowIndex: 1.5 }],
        }, 'rowIndex');

        refused({
            fields: [{ key: 'a', isOwn: 'yes' }],
        }, 'isOwn');

        refused({
            fields: [{ key: 'a', publishedText: 1 }],
        }, 'publishedText');
    });

    // Optional field properties accept their allowed values.
    test('_TC449_parseInput_acceptsOptionalFieldProperties', () => {
        expect(parseArchiveCreatorInput({
            fields: [{
                key: 'a',
                value: 'A',
                rowIndex: 0,
                isOwn: true,
                publishedText: 'Public',
            }],
        }).fields).toEqual([{
            key: 'a',
            value: 'A',
            rowIndex: 0,
            isOwn: true,
            publishedText: 'Public',
        }]);

        expect(parseArchiveCreatorInput({
            fields: [{
                key: 'b',
                value: null,
                isOwn: null,
                publishedText: null,
            }],
        }).fields).toEqual([{
            key: 'b',
            value: null,
            isOwn: null,
            publishedText: null,
        }]);
    });

    // Keys are trimmed and a missing value becomes null.
    test('_TC450_parseInput_normalizesFieldEntries', () => {
        const out = parseArchiveCreatorInput({
            fields: [
                { key: ' a ' },
                {
                    key: 'b',
                    value: 0,
                    rowIndex: 2,
                    isOwn: null,
                    publishedText: null,
                },
                {
                    key: ' code ',
                    value: 'A',
                    rowIndex: 0,
                    isOwn: true,
                    publishedText: 'Public',
                },
            ],
        });

        expect(out.fields).toEqual([
            { key: 'a', value: null },
            {
                key: 'b',
                value: 0,
                rowIndex: 2,
                isOwn: null,
                publishedText: null,
            },
            {
                key: 'code',
                value: 'A',
                rowIndex: 0,
                isOwn: true,
                publishedText: 'Public',
            },
        ]);
    });

    // Create takes only allowed keys and turns organisationskod into a field.
    test('_TC451_parseCreate_takesOnlyAllowedKeys', () => {
        expect(parseCreateArchiveCreatorBody({
            name: 'N',
            parentId: 1,
            startYear: 2000,
            endYear: null,
            organisationskod: ' 202100 ',
            isPublished: true,
            isUnderWork: true,
            description: 'ignored',
            creatorType: 'person',
            externalId: 'ignored',
        })).toEqual({
            name: 'N',
            parentId: 1,
            startYear: 2000,
            endYear: null,
            fields: [{
                key: 'organisationskod',
                value: '202100',
            }],
        });
    });

    // Create needs a name and an object body.
    test('_TC452_parseCreate_requiresNameAndObject', () => {
        expect(() => parseCreateArchiveCreatorBody({}))
            .toThrow('name is required');

        for (const body of [null, undefined, 'x', []]) {
            expect(() => parseCreateArchiveCreatorBody(body))
                .toThrow(ValidationError);
        }

        expect(() => parseCreateArchiveCreatorBody({
            name: ' ',
        })).toThrow(ValidationError);
    });

    // A missing or blank organisationskod adds no field; an invalid one is refused.
    test('_TC453_parseCreate_handlesOrganisationskod', () => {
        for (const organisationskod of [undefined, null, '  ']) {
            expect(parseCreateArchiveCreatorBody({
                name: 'N',
                organisationskod,
            }).fields).toBeUndefined();
        }

        expect(parseCreateArchiveCreatorBody({
            name: 'Research',
            organisationskod: '  123 ',
        })).toEqual({
            name: 'Research',
            fields: [{
                key: 'organisationskod',
                value: '123',
            }],
        });

        expect(() => parseCreateArchiveCreatorBody({
            name: 'N',
            organisationskod: 5,
        })).toThrow('must be a string');

        expect(() => parseCreateArchiveCreatorBody({
            name: 'N',
            organisationskod: 'a'.repeat(256),
        })).toThrow('at most 255');
    });

    // Edit must change something; clearing a value is a valid edit.
    test('_TC454_parseEditAndId_validatesUpdatesAndId', () => {
        for (const body of [{}, { fields: [] }, { externalId: 'x' }]) {
            expect(() => parseEditArchiveCreatorBody(body))
                .toThrow('Nothing to update');
        }

        expect(parseEditArchiveCreatorBody({
            description: null,
        })).toEqual({
            description: null,
        });

        expect(parseEditArchiveCreatorBody({
            fields: [{ key: 'a', value: 'b' }],
        }).fields).toHaveLength(1);

        expect(parseEditArchiveCreatorBody({
            fields: [{ key: 'code', value: null }],
        }).fields).toEqual([{
            key: 'code',
            value: null,
            rowIndex: undefined,
            isOwn: undefined,
            publishedText: undefined,
        }]);

        expect(parseArchiveCreatorId('12')).toBe(12);
        expect(parseArchiveCreatorId('1')).toBe(1);
        expect(parseArchiveCreatorId('123')).toBe(123);

        for (const raw of [
            '0', '-1', '1.5', 'abc', '',
            undefined, null, 5,
        ]) {
            expect(() => parseArchiveCreatorId(raw))
                .toThrow('valid archive creator id');
        }
    });
});