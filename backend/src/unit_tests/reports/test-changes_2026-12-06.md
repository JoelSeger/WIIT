# Unit test changes – 2026-12-06

After merging develop into Unit_Testing, 38 of the 306 unit tests failed in 3 test files, and
all 3 integration tests failed too. Two things had changed on develop: the tree service was
renamed (`rework-uri`), and migrations 013–015 changed how fields and tabs are stored. This file
lists what was changed so the tests can be found and checked again.

Result after the changes: 19 suites, 310 unit tests, 309 pass, and 3 integration tests, all
pass. The one that still fails (TC257) is listed in the last section.

No test id was removed or renumbered. Four new tests were added (TC408–TC411).

---

## 1. What changed in the code

- **`rework-uri`:** `NodeTreeService` is now `TreeService` (`services/treeService.ts`), and the
  tree routes moved from `nodeRoutes.ts` to `treeRoutes.ts`.
- **Migration 013 (shared fields and tabs):** a field no longer belongs to one node type. The
  same field can be used by several node types, each with its own tab, order and "required"
  setting. That information moved from `property_definitions` to a new link table,
  `node_type_properties`. The tabs, with their order, labels and kind, are now rows in
  `property_tabs` instead of a fixed list in the code. There is also a new data type, `integer`.
- **Migration 014:** tabs and fields per owner (`node_type_tabs`, `structure_type_tabs`,
  `archive_creator_tabs`, `structure_type_properties`, `archive_creator_properties`) and values
  on structures and arkivbildare (`structure_property_values`,
  `archive_creator_property_values`).
- **Migration 015:** two new columns on `structures`, `is_under_work` and
  `is_listed_in_navigator`.

---

## 2. Test database (test/sqliteSchema.ts)

The SQLite tables used by the integration tests were updated to migrations 013–015. The rows
that the migrations themselves insert (structure types and tabs) are added too, and they are
read from the migrations, so the test tables and the real ones stay the same. This made the 3
integration tests pass again.

---

## 3. Tests moved to another file (same id)

`nodeTreeService.test.ts` was renamed to `treeService.test.ts`, because the service it tests
was renamed. All tests kept their id. The top describe is now `TreeService`, so the report can
match it to `treeService.ts` for the coverage.

| TC id | Old file | New file |
|---|---|---|
| TC027–TC044 | nodeTreeService.test.ts | treeService.test.ts |

---

## 4. Tests that kept their id but were fixed

| TC id | File | Why it failed | What was changed |
|---|---|---|---|
| TC027–TC044 | treeService.test.ts | The class is now called `TreeService` | Uses `TreeService` |
| TC036, TC037, TC039, TC040, TC041 | treeService.test.ts | The fields now come per node type from `propertyDefinitions.findPlacedByNodeTypes` | Mocks that method instead of `findByIds` |
| TC038 | treeService.test.ts | Same as above | A value whose field cannot be found at all is still skipped; also checks that the service looked for it with `findByIds` |
| TC039 | treeService.test.ts | Same as above | Now checks that the fields of all node types are fetched in one call, each node type only once |
| TC213–TC215, TC234–TC237, TC251–TC253 | nodePropertyService.test.ts | The tabs now come from `property_tabs` (`findActiveTabs`) | The test gives the service the tab list as migration 013 creates it |
| TC213 | nodePropertyService.test.ts | Each tab in the form now has a `kind` | Expects `kind: "fields"` on both tabs |
| TC219, TC241 | nodePropertyService.test.ts | They reload the form after saving, same cause as above | Fixed by the tab list, test body unchanged |
| TC254 | nodePropertyService.test.ts | (Failed before on purpose) | Passes now: the service checks the tab list from `property_tabs`, which fixed the "toString" problem. Comment updated |
| TC359, TC360, TC363–TC366 | eadImport.test.ts | The import finds a node type's fields through `node_type_properties`; the test data still gave fields a `node_type_id` | Test data gives fields without a node type, plus link rows in `node_type_properties` |
| TC360 | eadImport.test.ts | A new field has no node type or order of its own any more | Checks the new field, and its link row with node type, tab and order (101, 102) |

---

## 5. New tests

| TC id | File | What it tests |
|---|---|---|
| TC408 | treeService.test.ts | `getTree_showsValueOfUnlinkedFieldLast` – a value whose field is not linked to the node's type is still shown, after the linked fields |
| TC409 | eadImport.test.ts | `importEad_reusesSharedFieldOfAnotherNodeType` – an existing field with the same key and a fitting type is reused and linked, no new field is made |
| TC410 | eadImport.test.ts | `importEad_makesKeyUniqueWhenTakenByOtherKindOfField` – when the key is used by another kind of field, the new field gets the node type's code added, and a number if that is taken too |
| TC411 | eadImport.test.ts | `importEad_convertsIntegerValues` – whole-number fields; other values are kept as text with a warning |

---

## 6. Tests that disappeared

No test id was retired.

---

## 7. Still failing

| TC id | File |
|---|---|
| TC257 | nodePropertyService.test.ts |
