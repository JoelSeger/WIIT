# Unit test changes – 2026-11-26

After merging develop into Unit_Testing, 10 tests failed and one suite (nodeService) could not
run at all. This file lists what was done so old test ids can be found again.

Result after the changes: 13 suites, 192 tests, 190 pass. The 2 that still fail (TC254, TC257)
fail on purpose, see the last section.

---

## 1. Tests moved to another file (same id)

`nodeService.test.ts` is gone. On develop `NodeService` was split up, and `getTree` now lives in
`NodeTreeService` with exactly the same code. So every test was moved as it is to
`../nodeTreeService.test.ts`, only the import and class name changed.

| TC id | Test | Old file | New file |
|---|---|---|---|
| TC027 | getTree_returnsNullWhenStructureMissing | nodeService.test.ts | nodeTreeService.test.ts |
| TC028 | getTree_returnsNullForUnpublishedStructureInPublicMode | nodeService.test.ts | nodeTreeService.test.ts |
| TC029 | getTree_returnsTreeForUnpublishedStructureWhenNotPublic | nodeService.test.ts | nodeTreeService.test.ts |
| TC030 | getTree_returnsEmptyListWhenStructureHasNoNodes | nodeService.test.ts | nodeTreeService.test.ts |
| TC031 | getTree_nestsChildrenUnderTheirParent | nodeService.test.ts | nodeTreeService.test.ts |
| TC032 | getTree_keepsSiblingOrderFromRepository | nodeService.test.ts | nodeTreeService.test.ts |
| TC033 | getTree_attachesNodeTypeToEachNode | nodeService.test.ts | nodeTreeService.test.ts |
| TC034 | getTree_leavesOutRowVersion | nodeService.test.ts | nodeTreeService.test.ts |
| TC035 | getTree_treatsNodeWithMissingParentAsRoot | nodeService.test.ts | nodeTreeService.test.ts |
| TC036 | getTree_attachesValuesWithTheirDefinition | nodeService.test.ts | nodeTreeService.test.ts |
| TC037 | getTree_sortsValuesByFieldThenValueOrder | nodeService.test.ts | nodeTreeService.test.ts |
| TC038 | getTree_skipsValuesWithUnknownDefinition | nodeService.test.ts | nodeTreeService.test.ts |
| TC039 | getTree_looksUpEachDefinitionOnlyOnce | nodeService.test.ts | nodeTreeService.test.ts |
| TC040 | getTree_hidesNonPublicFieldsInPublicMode | nodeService.test.ts | nodeTreeService.test.ts |
| TC041 | getTree_keepsNonPublicFieldsWhenNotPublic | nodeService.test.ts | nodeTreeService.test.ts |
| TC042 | getTree_dropsUnpublishedBranchInPublicMode | nodeService.test.ts | nodeTreeService.test.ts |
| TC043 | getTree_treatsNullOrZeroAsUnpublished | nodeService.test.ts | nodeTreeService.test.ts |
| TC044 | getTree_keepsUnpublishedNodesWhenNotPublic | nodeService.test.ts | nodeTreeService.test.ts |

---

## 2. Tests that kept their id but were fixed

Migration 012 added two columns to `node_types`: `can_be_root` and `has_activities`. The
services now read these flags instead of checking fixed type codes. Because of that the
`makeNodeType` helper got `canBeRoot` and `hasActivities` in these files:
nodeTreeService, nodeActivityService, nodeCreationService and nodePropertyService.

| TC id | File | Why it failed | What was changed |
|---|---|---|---|
| TC087 | buildEad3.test.ts | An empty field is written as `<p></p>`, the test looked for `<p/>` | Expects `<p></p>` now |
| TC103 | buildRaEad.test.ts | Same as TC087 | Expects `<p></p>` now |
| TC051 | nodeActivityService.test.ts | Passed, but only by luck (the flag was missing). It still tested the old "only process" rule | Sets `hasActivities: false` on the handlingsslag, comment updated |
| TC052 | nodeActivityService.test.ts | "This node type has no activities", the fake node type had no `hasActivities` | Fixed by the helper (`hasActivities: true`), test body unchanged |
| TC066 | nodeActivityService.test.ts | The checklist check was rewritten. It used to be one query on `hs.parent_id`, now it is a type query + `nodes.filterDescendantsOf`, and the message says "this node" instead of "this process" | Renamed from `replace_rejectsChecklistIdOutsideTheProcess` to `replace_rejectsChecklistIdOutsideTheNode`. Now checks that `filterDescendantsOf` leaves out the id and the new message. The check on `hs.parent_id` was removed since that query does not exist anymore |
| TC067 | nodeActivityService.test.ts | Same as TC052 | Fixed by the helper, test body unchanged |
| TC068 | nodeActivityService.test.ts | Same as TC052 | Fixed by the helper, also checks now that `filterDescendantsOf` gets the unique ids |
| TC069 | nodeActivityService.test.ts | Same as TC052 | Fixed by the helper, test body unchanged |
| TC204 | nodeCreationService.test.ts | The root rule is now `canBeRoot` (before: a fixed list ROOT_TYPES) | The verksamhetsomrade gets `canBeRoot: true` |

TC203 (nodeCreationService) did not fail, only its comment was updated to say it is the
`canBeRoot` flag that decides.

---

## 3. New tests

For things that are new on develop:

| TC id | File | What it tests |
|---|---|---|
| TC291 | nodeActivityService.test.ts | `replace_rejectsChecklistIdOfWrongType` – a checklist id that is not a handlingstyp is left out by the type query and gives a ValidationError (the other half of the old TC066) |
| TC292 | nodeActivityService.test.ts | `replace_allowsAnyNodeTypeWithHasActivities` – it is the flag that counts, not the code: a handlingsslag with `hasActivities = 1` can have activities |
| TC293 | nodeCreationService.test.ts | `createNode_acceptsAnyTypeWithCanBeRootAsRoot` – a processgrupp with `canBeRoot = 1` is accepted as a root |

New test files in this round (Group B): `../loadStructure.test.ts` (TC274–TC282) and
`xml.test.ts` (TC283–TC290).

---

## 4. Tests that disappeared

No test id was retired. The only file that is gone is `nodeService.test.ts`, and all of its
tests live on in `../nodeTreeService.test.ts` (section 1).

The only part of a test that was really dropped is the check on `hs.parent_id` in TC066. The
"is it below the node" check is now done by `nodes.filterDescendantsOf` and is tested in
TC066, the "is it a handlingstyp" part in TC291.

---

## 5. Still failing on purpose

| TC id | File | Why |
|---|---|---|
| TC254 | nodePropertyService.test.ts | Shows a bug in the service: a field with tabKey `"toString"` disappears from the form (`in` should be `Object.hasOwn`). Fails until the service is fixed |
| TC257 | nodePropertyService.test.ts | Shows a bug in the service: dates that do not exist (2026-02-30) are accepted. Fails until the service is fixed |

These are Group A and need a fix in `nodePropertyService.ts`, not in the tests.
