/**
 Unit tests for EadParser (ead/eadParser.ts), the first step of the EAD import.
 The parser is run on small XML strings, nothing is mocked except in the two tests that
 need fast-xml-parser itself to misbehave (XMLParser.prototype.parse is spied on there,
 since a file that passes the validator never makes the real parser throw).
 Covers parse: the empty file checks, the DOCTYPE / ENTITY block (XXE), invalid XML,
 a parser that throws or gives back nothing, a document without <ead> root, and the
 options the parser runs with (namespace prefixes removed, attributes with @_, values
 kept as trimmed strings, entities not expanded).


 Test Naming Convention: _TCnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing TC id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests
    (check the highest TC id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the TCnnn part stays.
 */


import { XMLParser } from 'fast-xml-parser';
import { EadParser } from '../ead/eadParser';


/* setup for the tests */

const VALID_EAD = '<ead><control><recordid>REC-1</recordid></control><archdesc level="fonds"/></ead>';


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('EadParser', () => {
    let parser: EadParser;

    beforeEach(() => {
        jest.restoreAllMocks();
        parser = new EadParser();
    });



    describe('parse - rejected input', () => {

        /*
         Verifies that anything that is not a string with some text in it counts as an empty
         file: undefined, null, a number, '' and a string of only whitespace.
         */
        test('_TC294_parse_rejectsEmptyOrNonStringInput', () => {
            for (const input of [undefined, null, 42, '', '   \n\t ']) {
                expect(() => parser.parse(input)).toThrow('The XML file is empty.');
            }
        });


        /*
         Verifies the XXE protection: a DOCTYPE or an ENTITY declaration is rejected before
         the XML is even validated, also when it is written in lower case.
         */
        test('_TC295_parse_rejectsDoctypeAndEntityDeclarations', () => {
            const doctype = '<?xml version="1.0"?><!DOCTYPE ead SYSTEM "file:///etc/passwd"><ead/>';
            const entity = '<?xml version="1.0"?><!ENTITY xxe "boom"><ead/>';
            const lowerCase = '<!doctype ead><ead/>';

            expect(() => parser.parse(doctype)).toThrow('DOCTYPE and ENTITY declarations are not allowed.');
            expect(() => parser.parse(entity)).toThrow('DOCTYPE and ENTITY declarations are not allowed.');
            expect(() => parser.parse(lowerCase)).toThrow('DOCTYPE and ENTITY declarations are not allowed.');
        });


        /*
         Verifies that XML that is not well-formed (a tag that is never closed, plain text)
         gives the "invalid XML" error from the validator step.
         */
        test('_TC296_parse_rejectsMalformedXml', () => {
            expect(() => parser.parse('<ead><archdesc></ead>')).toThrow('The uploaded file contains invalid XML.');
            expect(() => parser.parse('inte xml alls')).toThrow('The uploaded file contains invalid XML.');
        });


        /*
         Verifies that well-formed XML without an <ead> root element is rejected.
         */
        test('_TC297_parse_rejectsDocumentWithoutEadRoot', () => {
            expect(() => parser.parse('<archdesc level="fonds"/>')).toThrow('The XML document must have an EAD root element.');
        });


        /*
         Verifies that an error thrown inside fast-xml-parser is caught and replaced by our
         own message, so the internal error text never reaches the user.
         */
        test('_TC298_parse_wrapsParserErrors', () => {
            jest.spyOn(XMLParser.prototype, 'parse').mockImplementation(() => {
                throw new Error('internal parser failure');
            });

            expect(() => parser.parse(VALID_EAD)).toThrow('The XML file could not be parsed.');
        });


        /*
         Verifies the defensive check after parsing: if the parser gives back null or
         something that is not an object, it counts as "no EAD root".
         */
        test('_TC299_parse_rejectsNonObjectParserResult', () => {
            const spy = jest.spyOn(XMLParser.prototype, 'parse');

            spy.mockReturnValueOnce(null);
            expect(() => parser.parse(VALID_EAD)).toThrow('The XML document must have an EAD root element.');

            spy.mockReturnValueOnce('text');
            expect(() => parser.parse(VALID_EAD)).toThrow('The XML document must have an EAD root element.');
        });

    });



    describe('parse - valid input', () => {

        /*
         Verifies the parser options on a valid file: the namespace prefix is removed (so EAD3
         and RA-EAD give the same element names), attributes get the @_ prefix, values are
         trimmed and stay strings ("007" is not turned into 7), and &amp; is NOT expanded
         (that is left to eadMapper.ts).
         */
        test('_TC300_parse_returnsParsedObjectWithParserOptions', () => {
            const xml =
                '<e:ead xmlns:e="http://ead3.archivists.org/schema/" version="3">' +
                '<e:control><e:recordid>  007  </e:recordid></e:control>' +
                '<e:archdesc level="fonds"><e:did><e:unittitle>A &amp; B</e:unittitle></e:did></e:archdesc>' +
                '</e:ead>';

            const result = parser.parse(xml);
            const ead = result.ead as Record<string, any>;

            expect(ead['@_version']).toBe('3');
            expect(ead.control.recordid).toBe('007');
            expect(ead.archdesc['@_level']).toBe('fonds');
            expect(ead.archdesc.did.unittitle).toBe('A &amp; B');
        });

    });

});
