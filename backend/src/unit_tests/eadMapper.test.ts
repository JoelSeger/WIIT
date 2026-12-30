/**
 Unit tests for EadMapper (ead/eadMapper.ts), the second step of the EAD import.
 The mapper only works on the plain object that fast-xml-parser gives back, so the tests
 build those objects by hand (attributes as "@_name", element text as "#text" or a plain
 string). The parser is not used and nothing is mocked.
 Covers detectEadFormat, map (the metadata from <control> / <eadheader>, the errors for a
 missing title or archive description, the RA-EAD archive and arkivbildare) and mapNode
 (every field and property it reads, the "no title" checks, the text clean-up: entities,
 CRLF, Klara's escaped <br/>, <head> labels, paragraphs, and the walk over c / c01-c12).


 Test Naming Convention: _TCnnn_<function>_<description> (for verification-doc match!)

 IMPORTANT : test IDs are permanent!!
  - never renumber, reuse or swap an existing TC id, not even to "tidy up" the order.
    The id links the test to the verification doc and to every old test report.
  - a new test always gets the next free number across ALL files in src/unit_tests
    (check the highest TC id first), no matter where in the file it is placed.
  - if a test is removed, its id is retired and not given to another test.
  - renaming the description part is ok, the TCnnn part stays.
 */


import { EadMapper, detectEadFormat } from '../ead/eadMapper';
import type { EadIssue, EadNode, ParsedEad } from '../ead/ead.types';


/* setup for the tests */

type Obj = Record<string, unknown>;

const TITLE_CONTROL: Obj = { filedesc: { titlestmt: { titleproper: 'Klassificeringsstruktur' } } };
const TITLE_HEADER: Obj = { eadid: '5', filedesc: { titlestmt: { titleproper: 'Arkivförteckning' } } };

const ead3Doc = (archdesc: unknown, control: Obj = TITLE_CONTROL, eadAttrs: Obj = {}): ParsedEad =>
    ({ ead: { ...eadAttrs, control, archdesc } });

const raEadDoc = (archdesc: unknown, eadheader: Obj = TITLE_HEADER): ParsedEad =>
    ({ ead: { eadheader, archdesc } });

/*
 Runs one <c> through map() under a plain archdesc and gives back the mapped <c>.
 The format decides which rules mapNode uses (EAD3 or RA-EAD).
 */
const mapComponent = (
    c: Obj,
    format: 'ead3' | 'ra-ead' = 'ead3',
    errors: EadIssue[] = [],
    warnings: EadIssue[] = [],
): EadNode => {
    const archdesc = { did: { unittitle: 'Rot' }, dsc: { c } };
    const doc = format === 'ead3' ? ead3Doc(archdesc) : raEadDoc(archdesc);
    return new EadMapper().map(doc, errors, warnings).rootNode!.children[0]!;
};


/*
 ──────────────────────────────────────
 The Tests
 ──────────────────────────────────────
 */

describe('EadMapper', () => {
    let mapper: EadMapper;
    let errors: EadIssue[];
    let warnings: EadIssue[];

    beforeEach(() => {
        mapper = new EadMapper();
        errors = [];
        warnings = [];
    });



    describe('detectEadFormat', () => {

        /*
         Verifies that an <ead> with <eadheader> is RA-EAD, and that everything else
         (<control>, an empty object, a missing or non-object value) counts as EAD3.
         */
        test('_TC301_detectEadFormat_eadheaderMeansRaEad', () => {
            expect(detectEadFormat({ eadheader: {} })).toBe('ra-ead');
            expect(detectEadFormat({ control: {} })).toBe('ead3');
            expect(detectEadFormat({})).toBe('ead3');
            expect(detectEadFormat(undefined)).toBe('ead3');
            expect(detectEadFormat('text')).toBe('ead3');
        });

    });



    describe('map - metadata', () => {

        /*
         Verifies that all metadata is read from an EAD3 <control>. The first <language> has
         an empty langcode, so the second one is used. countryCode is never read and stays
         null. There are no errors and no warnings.
         */
        test('_TC302_map_readsEad3Metadata', () => {
            const control = {
                '@_audience': 'external',
                recordid: 'REC-1',
                filedesc: {
                    titlestmt: { titleproper: 'Klassificeringsstruktur' },
                    editionstmt: { edition: '2.0' },
                },
                maintenanceagency: { agencyname: 'Malmö universitet' },
                languagedeclaration: {
                    language: [{ '@_langcode': '' }, { '@_langcode': 'swe' }],
                    script: { '@_scriptcode': 'Latn' },
                },
            };

            const result = mapper.map(ead3Doc({ did: { unittitle: 'Rot' } }, control, { '@_version': '3.0' }), errors, warnings);

            expect(result.metadata).toEqual({
                format: 'ead3',
                recordId: 'REC-1',
                titleProper: 'Klassificeringsstruktur',
                edition: '2.0',
                agencyName: 'Malmö universitet',
                countryCode: null,
                languageCode: 'swe',
                scriptCode: 'Latn',
                publicationStatus: 'external',
                eadVersion: '3.0',
            });
            expect(errors).toEqual([]);
            expect(warnings).toEqual([]);
        });


        /*
         Verifies the fallbacks: a <maintenanceagency> with plain text (no <agencyname>) is
         used as the agency name, a missing @version becomes "EAD3", and the fields that are
         not in the file are null.
         */
        test('_TC303_map_usesMetadataFallbacks', () => {
            const control = { ...TITLE_CONTROL, maintenanceagency: 'Arkivet' };

            const { metadata } = mapper.map(ead3Doc({ did: { unittitle: 'Rot' } }, control), errors, warnings);

            expect(metadata.agencyName).toBe('Arkivet');
            expect(metadata.eadVersion).toBe('EAD3');
            expect(metadata.recordId).toBeNull();
            expect(metadata.edition).toBeNull();
            expect(metadata.languageCode).toBeNull();
            expect(metadata.scriptCode).toBeNull();
            expect(metadata.publicationStatus).toBeNull();
        });


        /*
         Verifies that an RA-EAD file reads its metadata from <eadheader>, takes the record id
         from <eadid> (a <recordid> there is ignored) and gets "RA-EAD" as version.
         */
        test('_TC304_map_readsRaEadMetadataFromEadheader', () => {
            const header = { ...TITLE_HEADER, recordid: 'ignoreras' };

            const { metadata } = mapper.map(raEadDoc({ did: { unittitle: 'Arkivet' } }, header), errors, warnings);

            expect(metadata.format).toBe('ra-ead');
            expect(metadata.recordId).toBe('5');
            expect(metadata.titleProper).toBe('Arkivförteckning');
            expect(metadata.eadVersion).toBe('RA-EAD');
        });


        /*
         Verifies that a missing document title gives an error, with the path of the element
         that is missing in each format. The archdesc has its own title, so it is still mapped.
         */
        test('_TC305_map_addsErrorWhenTitleIsMissing', () => {
            const ead3 = mapper.map(ead3Doc({ did: { unittitle: 'Rot' } }, {}), errors, warnings);
            expect(ead3.rootNode?.name).toBe('Rot');
            expect(errors).toEqual([{
                path: '/ead/control/filedesc/titlestmt/titleproper',
                message: 'The EAD document title is missing.',
            }]);

            const raErrors: EadIssue[] = [];
            new EadMapper().map(raEadDoc({ did: { unittitle: 'Arkivet' } }, {}), raErrors, []);
            expect(raErrors[0]).toEqual({
                path: '/ead/eadheader/filedesc/titlestmt/titleproper',
                message: 'The EAD document title is missing.',
            });
        });


        /*
         Verifies the worst case: no document title and no <archdesc>. The root node is null
         and there are three errors (title, node, archive description). The archive is null
         too, also for an RA-EAD file, since there is no root node to name it.
         */
        test('_TC306_map_returnsNullRootWithoutTitleOrArchdesc', () => {
            const result = mapper.map({ ead: { control: {} } }, errors, warnings);

            expect(result.rootNode).toBeNull();
            expect(result.archive).toBeNull();
            expect(errors.map((e) => e.message)).toEqual([
                'The EAD document title is missing.',
                'The node must have a title or unit identifier.',
                'The archive description could not be mapped.',
            ]);
            expect(errors[2]!.path).toBe('/ead/archdesc');

            const raResult = new EadMapper().map({ ead: { eadheader: {} } }, [], []);
            expect(raResult.rootNode).toBeNull();
            expect(raResult.archive).toBeNull();
        });


        /*
         Verifies that an <archdesc> without a title takes the document title instead, gets
         a warning about it, and is an ead_root node.
         */
        test('_TC307_map_usesDocumentTitleForUntitledArchdesc', () => {
            const { rootNode } = mapper.map(ead3Doc({ '@_level': 'fonds' }), errors, warnings);

            expect(rootNode?.name).toBe('Klassificeringsstruktur');
            expect(rootNode?.nodeType).toBe('ead_root');
            expect(errors).toEqual([]);
            expect(warnings).toEqual([{
                path: '/ead/archdesc',
                message: 'The archive description has no title; the EAD document title was used as a fallback.',
            }]);
        });


        /*
         Verifies that map can be called without the errors / warnings lists (they default
         to new empty lists) and still maps the file.
         */
        test('_TC308_map_worksWithoutIssueLists', () => {
            const result = mapper.map(ead3Doc({}));

            expect(result.rootNode?.name).toBe('Klassificeringsstruktur');
        });

    });



    describe('map - RA-EAD archive', () => {

        /*
         Verifies the archive of an RA-EAD file: the name is the archdesc title, the
         arkivbildare comes from <origination><corpname> with its @authfilenumber, and the
         description is <custodhist> followed by the fonds-level <odd>, with a blank line between.
         */
        test('_TC309_map_readsArchiveAndCreatorFromRaEad', () => {
            const archdesc = {
                '@_level': 'fonds',
                did: {
                    unittitle: 'Gemensam förvaltning',
                    origination: {
                        corpname: { '@_role': 'arkivbildare', '@_authfilenumber': '/5', '#text': 'Malmö högskola 1998-2015' },
                    },
                },
                custodhist: { p: 'Historik.' },
                odd: { p: 'Anmärkning.' },
            };

            const { archive } = mapper.map(raEadDoc(archdesc), errors, warnings);

            expect(archive).toEqual({
                name: 'Gemensam förvaltning',
                creatorName: 'Malmö högskola 1998-2015',
                creatorExternalId: '/5',
                description: 'Historik.\n\nAnmärkning.',
            });
        });


        /*
         Verifies the archive fallbacks: a <persname> is used when there is no <corpname>, a
         file without <origination> gives no creator, and no history text gives description null.
         */
        test('_TC310_map_archiveFallsBackToPersnameOrNothing', () => {
            const withPerson = mapper.map(raEadDoc({
                did: { unittitle: 'Privatarkiv', origination: { persname: 'Anna Andersson' } },
            }), errors, warnings);
            expect(withPerson.archive).toEqual({
                name: 'Privatarkiv', creatorName: 'Anna Andersson', creatorExternalId: null, description: null,
            });

            const withoutCreator = new EadMapper().map(raEadDoc({ did: { unittitle: 'Okänt' } }), [], []);
            expect(withoutCreator.archive).toEqual({
                name: 'Okänt', creatorName: null, creatorExternalId: null, description: null,
            });
        });


        /*
         Verifies that an EAD3 file never gets an archive, even with an <origination>.
         */
        test('_TC311_map_ead3HasNoArchive', () => {
            const { archive } = mapper.map(ead3Doc({
                did: { unittitle: 'Rot', origination: { corpname: 'Kommunen' } },
            }), errors, warnings);

            expect(archive).toBeNull();
        });

    });



    describe('mapNode - node fields', () => {

        /*
         Verifies the full node a normal EAD3 <c> becomes: attributes, title, unitid and its
         label, the abstract, scopecontent without its <head> (Klara's escaped <br/> and CRLF
         become \n, &amp; is decoded) and appraisal with one paragraph per <p>.
         */
        test('_TC312_mapNode_mapsAllBasicFields', () => {
            const node = mapComponent({
                '@_id': 'n1',
                '@_level': 'otherlevel',
                '@_otherlevel': 'process',
                '@_audience': 'external',
                did: {
                    unittitle: 'Hantera ärenden',
                    unitid: { '@_label': 'Kod', '#text': '1.1' },
                    abstract: 'Kort.',
                },
                scopecontent: { head: 'Beskrivning', p: 'Rad ett&lt;br/&gt;Rad två\r\nRad tre &amp; mer' },
                appraisal: { head: 'Gallring', p: ['Bevaras.', 'Gallras efter 2 år.'] },
            });

            expect(node).toEqual({
                nodeType: 'ead_component',
                name: 'Hantera ärenden',
                unitid: '1.1',
                unitidLabel: 'Kod',
                eadId: 'n1',
                level: 'otherlevel',
                otherlevel: 'process',
                structuralUnitDescription: null,
                didNotes: [],
                audience: 'external',
                description: 'Kort.',
                scopeContent: 'Rad ett\nRad två\nRad tre & mer',
                appraisal: 'Bevaras.\n\nGallras efter 2 år.',
                accessRestrict: null,
                modifiedAt: null,
                modifiedBy: null,
                validFrom: null,
                validTo: null,
                properties: [],
                refs: [],
                children: [],
            });
        });


        /*
         Verifies that the title and the abstract are also read when they sit directly on
         the <c> instead of inside <did>.
         */
        test('_TC313_mapNode_readsTitleAndAbstractOutsideDid', () => {
            const node = mapComponent({ unittitle: 'Utanför did', abstract: 'Sammanfattning' });

            expect(node.name).toBe('Utanför did');
            expect(node.description).toBe('Sammanfattning');
        });


        /*
         Verifies how the different <unitid> are told apart: "modified" is a timestamp,
         "modifiedby" a user (localtype is case-insensitive), "relations" holds <ref> links,
         the first plain one is the identifier and every extra one is kept as a property.
         */
        test('_TC314_mapNode_splitsUnitidByLocaltype', () => {
            const node = mapComponent({
                did: {
                    unittitle: 'Nod',
                    unitid: [
                        { '@_localtype': 'modified', '#text': '2026-03-01T10:15:00Z' },
                        { '@_localtype': 'ModifiedBy', '#text': 'anna' },
                        {
                            '@_localtype': 'relations',
                            ref: [
                                { '@_target': 'n2', '@_linkrole': 'see', '#text': 'Relaterad' },
                                { '@_target': 'n3' },
                            ],
                        },
                        '1',
                        { '@_localtype': 'Extra', '@_label': 'Gammal', '#text': 'A-1' },
                        'B-2',
                    ],
                },
            });

            expect(node.unitid).toBe('1');
            expect(node.unitidLabel).toBeNull();
            expect(node.modifiedAt).toEqual(new Date('2026-03-01T10:15:00Z'));
            expect(node.modifiedBy).toBe('anna');
            expect(node.refs).toEqual([
                { targetEadId: 'n2', label: 'Relaterad', linkRole: 'see' },
                { targetEadId: 'n3', label: null, linkRole: null },
            ]);
            expect(node.properties).toEqual([
                { element: 'unitid', localtype: 'extra', label: 'Gammal', value: 'A-1' },
                { element: 'unitid', localtype: null, label: null, value: 'B-2' },
            ]);
        });


        /*
         Verifies that a "modified" unitid that is not a date, or is empty, gives modifiedAt null.
         */
        test('_TC315_mapNode_ignoresInvalidModifiedDate', () => {
            const invalid = mapComponent({
                did: { unittitle: 'Nod', unitid: { '@_localtype': 'modified', '#text': 'igår' } },
            });
            const empty = mapComponent({
                did: { unittitle: 'Nod', unitid: { '@_localtype': 'modified' } },
            });

            expect(invalid.modifiedAt).toBeNull();
            expect(empty.modifiedAt).toBeNull();
        });


        /*
         Verifies that all <didnote> are kept and that the one with localtype
         "structuralunitdescription" (any case) names the level. Without didnotes both are empty.
         */
        test('_TC316_mapNode_readsDidNotesAndStructuralUnitDescription', () => {
            const node = mapComponent({
                did: {
                    unittitle: 'Nod',
                    didnote: [
                        { '@_localtype': 'note', '#text': 'Annat' },
                        { '@_localtype': 'StructuralUnitDescription', '#text': 'Verksamhetsområde' },
                    ],
                },
            });

            expect(node.structuralUnitDescription).toBe('Verksamhetsområde');
            expect(node.didNotes).toEqual([
                { localtype: 'note', text: 'Annat' },
                { localtype: 'StructuralUnitDescription', text: 'Verksamhetsområde' },
            ]);

            const noNotes = mapComponent({ did: { unittitle: 'Nod', didnote: { '#text': 'Utan typ' } } });
            expect(noNotes.structuralUnitDescription).toBeNull();
            expect(noNotes.didNotes).toEqual([{ localtype: null, text: 'Utan typ' }]);
        });


        /*
         Verifies that validFrom / validTo come from <unitdatestructured><daterange> and that
         only full YYYY-MM-DD dates are kept ("2026" becomes null).
         */
        test('_TC317_mapNode_readsOnlyFullDatesFromDaterange', () => {
            const node = mapComponent({
                did: {
                    unittitle: 'Nod',
                    unitdatestructured: { daterange: { fromdate: '2026-01-01', todate: '2026' } },
                },
            });

            expect(node.validFrom).toBe('2026-01-01');
            expect(node.validTo).toBeNull();
        });

    });



    describe('mapNode - missing title', () => {

        /*
         Verifies that a <c> with neither title nor unitid gives an error with its path and
         is left out, together with its children (they are not even looked at, so there is
         only one error).
         */
        test('_TC318_mapNode_dropsComponentWithoutTitleOrUnitid', () => {
            const { rootNode } = mapper.map(ead3Doc({
                did: { unittitle: 'Rot' },
                dsc: { c: { did: {}, c: { did: { unittitle: 'Barn' } } } },
            }), errors, warnings);

            expect(rootNode?.children).toEqual([]);
            expect(errors).toEqual([{
                path: '/ead/archdesc/c',
                message: 'The node must have a title or unit identifier.',
            }]);
        });


        /*
         Verifies that a <c> with only a unitid gets the unitid as name. In EAD3 this gives a
         warning; in RA-EAD it does not, since volumes never have a title there.
         */
        test('_TC319_mapNode_usesUnitidAsNameWithWarningOnlyInEad3', () => {
            const ead3Node = mapComponent({ did: { unitid: '42' } }, 'ead3', errors, warnings);
            expect(ead3Node.name).toBe('42');
            expect(warnings).toEqual([{
                path: '/ead/archdesc/c',
                message: 'The node has no title; its unit identifier will be used.',
            }]);

            const raWarnings: EadIssue[] = [];
            const raNode = mapComponent({ did: { unitid: '42' } }, 'ra-ead', [], raWarnings);
            expect(raNode.name).toBe('42');
            expect(raWarnings).toEqual([]);
        });

    });



    describe('mapNode - properties', () => {

        /*
         Verifies that in RA-EAD a <unittitle label="..."> that differs from the title is kept
         as a property. A label equal to the title, or any label in EAD3, is not.
         */
        test('_TC320_mapNode_keepsDifferentUnittitleLabelOnlyInRaEad', () => {
            const unittitle = { '@_label': 'Fakturor 1998', '#text': 'Fakturor' };

            expect(mapComponent({ did: { unittitle } }, 'ra-ead').properties).toEqual([
                { element: 'unittitle_label', localtype: null, label: null, value: 'Fakturor 1998' },
            ]);
            expect(mapComponent({ did: { unittitle: { '@_label': 'Fakturor', '#text': 'Fakturor' } } }, 'ra-ead').properties)
                .toEqual([]);
            expect(mapComponent({ did: { unittitle } }, 'ead3').properties).toEqual([]);
        });


        /*
         Verifies that free-text <unitdate> are kept as properties with their label, and
         that an empty one is skipped.
         */
        test('_TC321_mapNode_keepsUnitdateAsText', () => {
            const node = mapComponent({
                did: { unittitle: 'Nod', unitdate: [{ '@_label': 'Tid', '#text': '1998 -- 2015' }, ''] },
            });

            expect(node.properties).toEqual([
                { element: 'unitdate', localtype: null, label: 'Tid', value: '1998 -- 2015' },
            ]);
        });


        /*
         Verifies <physdesc>: an <extent> with @unit becomes "26 vol.", several extents are
         joined with ", ", plain text is kept as it is, and an empty one is skipped.
         */
        test('_TC322_mapNode_formatsPhysdescExtents', () => {
            const node = mapComponent({
                did: {
                    unittitle: 'Nod',
                    physdesc: [
                        { extent: { '@_unit': 'vol.', '#text': '26' } },
                        {
                            '@_localtype': 'omfang',
                            '@_label': 'Omfång',
                            extent: [{ '#text': '3' }, { '@_unit': 'hyllmeter', '#text': '1,5' }],
                        },
                        'Två kartonger',
                        { extent: {} },
                    ],
                },
            });

            expect(node.properties).toEqual([
                { element: 'physdesc', localtype: null, label: null, value: '26 vol.' },
                { element: 'physdesc', localtype: 'omfang', label: 'Omfång', value: '3, 1,5 hyllmeter' },
                { element: 'physdesc', localtype: null, label: null, value: 'Två kartonger' },
            ]);
        });


        /*
         Verifies <physloc>: the type is read from @localtype (EAD3) or @type (EAD 2002),
         a physloc without either has localtype null, and an empty one is skipped.
         */
        test('_TC323_mapNode_readsPhyslocTypeFromLocaltypeOrType', () => {
            const node = mapComponent({
                did: {
                    unittitle: 'Nod',
                    physloc: [
                        { '@_localtype': 'hylla', '#text': 'H1' },
                        { '@_type': 'rum', '#text': 'R2' },
                        'Plan 3',
                        '',
                    ],
                },
            });

            expect(node.properties).toEqual([
                { element: 'physloc', localtype: 'hylla', label: null, value: 'H1' },
                { element: 'physloc', localtype: 'rum', label: null, value: 'R2' },
                { element: 'physloc', localtype: null, label: null, value: 'Plan 3' },
            ]);
        });


        /*
         Verifies that <accessrestrict> is read both from the <c> and from Klara's invalid
         nested <c><archdesc><accessrestrict>, joined with a line break and without the <head>.
         */
        test('_TC324_mapNode_readsAccessRestrictAlsoFromNestedArchdesc', () => {
            const both = mapComponent({
                did: { unittitle: 'Nod' },
                accessrestrict: { p: 'Sekretess enligt OSL.' },
                archdesc: { accessrestrict: { head: 'Sekretess', p: 'Klara-sekretess.' } },
            });
            const nestedOnly = mapComponent({
                did: { unittitle: 'Nod' },
                archdesc: { accessrestrict: { p: 'Klara-sekretess.' } },
            });

            expect(both.accessRestrict).toBe('Sekretess enligt OSL.\nKlara-sekretess.');
            expect(nestedOnly.accessRestrict).toBe('Klara-sekretess.');
        });


        /*
         Verifies that <legalstatus> is kept as a property.
         */
        test('_TC325_mapNode_keepsLegalstatus', () => {
            const node = mapComponent({ did: { unittitle: 'Nod' }, legalstatus: { p: 'Allmän handling' } });

            expect(node.properties).toEqual([
                { element: 'legalstatus', localtype: null, label: null, value: 'Allmän handling' },
            ]);
        });


        /*
         Verifies that <custodhist> becomes a property in RA-EAD (one paragraph per <p>),
         and is ignored in EAD3.
         */
        test('_TC326_mapNode_keepsCustodhistOnlyInRaEad', () => {
            const c = { did: { unittitle: 'Nod' }, custodhist: { p: ['Del 1', 'Del 2'] } };

            expect(mapComponent(c, 'ra-ead').properties).toEqual([
                { element: 'custodhist', localtype: null, label: null, value: 'Del 1\n\nDel 2' },
            ]);
            expect(mapComponent(c, 'ead3').properties).toEqual([]);
        });


        /*
         Verifies <odd> in EAD3: the key comes from @localtype or @type, the label from <head>
         (which is not part of the value), and an <odd> with only a <head> is skipped.
         */
        test('_TC327_mapNode_readsOddKeyLabelAndValue', () => {
            const node = mapComponent({
                did: { unittitle: 'Nod' },
                odd: [
                    { '@_localtype': 'diarienummer', head: 'Diarienummer', p: '123' },
                    { '@_type': 'notering', p: 'Text' },
                    { p: 'Utan typ' },
                    { head: 'Bara rubrik' },
                ],
            });

            expect(node.properties).toEqual([
                { element: 'odd', localtype: 'diarienummer', label: 'Diarienummer', value: '123' },
                { element: 'odd', localtype: 'notering', label: null, value: 'Text' },
                { element: 'odd', localtype: null, label: null, value: 'Utan typ' },
            ]);
        });


        /*
         Verifies that in RA-EAD an <odd> without type or head is the Anmärkning field.
         */
        test('_TC328_mapNode_raEadOddDefaultsToAnmarkning', () => {
            const node = mapComponent({ did: { unittitle: 'Nod' }, odd: { p: 'En anmärkning' } }, 'ra-ead');

            expect(node.properties).toEqual([
                { element: 'odd', localtype: 'anmarkning', label: 'Anmärkning', value: 'En anmärkning' },
            ]);
        });


        /*
         Verifies that each <relations><relation> becomes a property built from its
         attributes, and that missing attributes are null.
         */
        test('_TC329_mapNode_readsRelationsFromAttributes', () => {
            const node = mapComponent({
                did: { unittitle: 'Nod' },
                relations: {
                    relation: [
                        { '@_otherrelationtype': 'lank', '@_linktitle': 'Webb', '@_href': 'https://example.se' },
                        {},
                    ],
                },
            });

            expect(node.properties).toEqual([
                { element: 'relation', localtype: 'lank', label: 'Webb', value: 'https://example.se' },
                { element: 'relation', localtype: null, label: null, value: null },
            ]);
        });

    });



    describe('mapNode - text handling', () => {

        /*
         Verifies that the entities the parser leaves in the text are decoded: hex and decimal
         character references and the five named ones. &amp; is decoded last, so &amp;amp;
         becomes &amp; and not &.
         */
        test('_TC330_mapNode_decodesXmlEntities', () => {
            const node = mapComponent({
                did: { unittitle: 'Malm&#246; &#x00E5;r &lt;1&gt; &quot;A&quot; &apos;B&apos; &amp;amp;' },
            });

            expect(node.name).toBe('Malmö år <1> "A" \'B\' &amp;');
        });


        /*
         Verifies how text is collected: CR and CRLF become \n, a number is turned into text,
         and for an element with children the text of every child is joined with \n while
         attributes are skipped.
         */
        test('_TC331_mapNode_collectsTextFromMixedValues', () => {
            const node = mapComponent({
                did: {
                    unittitle: 1998,
                    abstract: 'Rad 1\r\nRad 2\rRad 3',
                },
                appraisal: { '@_lang': 'swe', emph: ['Viktig', 'text'], ref: { '#text': 'länk' } },
            });

            expect(node.name).toBe('1998');
            expect(node.description).toBe('Rad 1\nRad 2\nRad 3');
            expect(node.appraisal).toBe('Viktig\ntext\nlänk');
        });


        /*
         Verifies two odd inputs: a <did> that comes as a list (only the first one is used),
         and a title that is not text at all (a boolean), which counts as no title.
         */
        test('_TC332_mapNode_handlesListAndNonTextValues', () => {
            const listDid = mapComponent({ did: [{ unittitle: 'Första' }, { unittitle: 'Andra' }] });
            const booleanTitle = mapComponent({ did: { unittitle: true, unitid: '7' } });

            expect(listDid.name).toBe('Första');
            expect(booleanTitle.name).toBe('7');
        });


        /*
         Verifies that scopecontent is null when it is missing or only holds Klara's escaped
         <br/>, and that a plain string without <p> works too.
         */
        test('_TC333_mapNode_scopeContentEdgeCases', () => {
            expect(mapComponent({ did: { unittitle: 'Nod' } }).scopeContent).toBeNull();
            expect(mapComponent({ did: { unittitle: 'Nod' }, scopecontent: { p: '&lt;br/&gt;' } }).scopeContent).toBeNull();
            expect(mapComponent({ did: { unittitle: 'Nod' }, scopecontent: 'Bara text' }).scopeContent).toBe('Bara text');
        });


        /*
         Verifies that a block element given as a list can mix plain text and <p>
         elements, and that each becomes its own paragraph.
         */
        test('_TC334_mapNode_blockTextMixesStringsAndParagraphs', () => {
            const node = mapComponent({ did: { unittitle: 'Nod' }, appraisal: ['Rad A', { p: 'Rad B' }] });

            expect(node.appraisal).toBe('Rad A\n\nRad B');
        });

    });



    describe('mapNode - children', () => {

        /*
         Verifies the walk over the tree: top components come from <archdesc><dsc>, deeper ones
         sit directly in their parent, c and c01-c12 are all read (lists too), other keys such
         as c13 or head are not components, and each path shows where the node is.
         */
        test('_TC335_mapNode_readsComponentsAtEveryLevel', () => {
            const { rootNode } = mapper.map(ead3Doc({
                did: { unittitle: 'Rot' },
                dsc: {
                    head: 'Innehåll',
                    c01: [
                        { did: { unittitle: 'A' }, c02: [{ did: { unittitle: 'A1' } }, { did: {} }] },
                        { did: { unittitle: 'B' } },
                    ],
                    c: { did: { unittitle: 'C' }, c: { did: { unittitle: 'C1' } } },
                    c12: { did: { unittitle: 'D' } },
                    c13: { did: { unittitle: 'Inte en komponent' } },
                },
            }), errors, warnings);

            const names = (nodes: EadNode[]): unknown[] =>
                nodes.map((n) => (n.children.length ? [n.name, names(n.children)] : n.name));

            expect(names(rootNode!.children)).toEqual([['A', ['A1']], 'B', ['C', ['C1']], 'D']);
            expect(errors).toEqual([{
                path: '/ead/archdesc/c01/c02',
                message: 'The node must have a title or unit identifier.',
            }]);
        });


        /*
         Verifies that mapNode can be called on its own: without a fallback title (the default
         is null) an untitled archdesc gives an error and null.
         */
        test('_TC336_mapNode_withoutFallbackTitleRejectsUntitledArchdesc', () => {
            const result = mapper.mapNode({ did: {} }, 'archdesc', '/ead/archdesc', errors, warnings);

            expect(result).toBeNull();
            expect(errors).toEqual([{ path: '/ead/archdesc', message: 'The node must have a title or unit identifier.' }]);
        });

    });

});
