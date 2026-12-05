# Unit test changes – 2026-12-04

After merging develop into Unit_Testing, 139 of the 287 tests failed in 8 test files. The code
on develop works the same as before, but the services now get their repositories in a new way
(the `knex-trx-fix` branch). The tests still built the services the old way, so the services
crashed before they could do anything. This file lists what was changed so the tests can be
found and checked again.

Result after the changes: 17 suites, 287 tests, 285 pass. The 2 that still fail (TC254, TC257)
are listed in the last section.

No test id was added, removed or renumbered. No test name was changed.

---

## 1. What changed in the code

Before, a service got `knex` in its constructor (and sometimes a set of repository functions
like `repos.nodes(trx)`), and opened transactions itself with `knex.transaction(...)`.

Now every service gets one `UnitOfWork` (in `config/db.ts`):

- `uow.repos.nodes.findById(...)` is used to read, outside a transaction.
- `uow.run(async (repos) => { ... })` is used to write. Everything inside runs in one
  transaction, and `repos` are the repositories of that transaction.

The rules in the services (checks, error messages, what is saved) did not change.

---

## 2. What changed in every test file

The tests now give the service a fake `UnitOfWork` instead of the old `knex` and repositories:

```ts
const uow = {
    repos,
    run: jest.fn(async (work) => work(repos)),
};
service = new NodePropertyService(uow);
```

`repos` is built from the same jest.fn() mocks the tests already had, so almost all test
bodies stayed the same. Where a test checked `knex.transaction`, it now checks `uow.run`.

The comment at the top of each file was updated to explain the new setup.

---

## 3. Changes per file

| File | Tests | What was changed |
|---|---|---|
| userService.test.ts | TC073 | Only the setup: the user repository is given through `uow.repos.user` |
| authService.test.ts | TC070 | Only the setup: `uow.repos.user` and `uow.repos.adGroupRoles` |
| searchService.test.ts | TC001–TC026 | Only the setup: `uow.repos.search`. The header also said the SQL was tested in `searchRepository.test.ts`, which does not exist, so that sentence was corrected |
| nodeTreeService.test.ts | TC027–TC044 | Only the setup: the four repositories are given through `uow.repos` instead of four constructor arguments |
| structureCreatorService.test.ts | TC045–TC062 | The four `jest.mock(...)` lines for the repository classes were removed, the service does not build repositories itself anymore. The mocks are given through the fake `uow`. `knex.transaction` checks became `uow.run` checks (TC045, TC046, TC058) |
| nodeActivityService.test.ts | TC050–TC069, TC291, TC292 | Same setup change, and the `jest.mock(...)` lines were removed. The service used to run two SQL queries itself for the checklist and strukturenhet checks. That is now done by `nodes.findStructureUnitIds(ids, typeCode)`, so the fake query builder (`makeQuery`) was removed and the tests mock that method instead (TC052, TC066, TC067, TC068, TC291) |
| nodeCreationService.test.ts | TC200–TC211, TC293 | Same setup change. The type `NodeCreationProperties` no longer exists, the test uses `NodeEditProperties` instead. TC210 now checks that the property values are saved with the same repositories that `uow.run` gave (before: the same `trx`). The comments in TC210 and TC211 were updated to match |
| nodePropertyService.test.ts | TC212–TC273 | Same setup change. `snapshotValues` and `saveValuesInTransaction` now take the repositories as first argument instead of `trx`, so those calls were changed. The tests that check the transaction were rewritten, see section 4 |

---

## 4. Transaction tests in nodePropertyService.test.ts

The old tests checked that each repository function was called with `trx`. That does not exist
anymore, so these tests now check the same idea in the new way. To make this possible, the
reads (`uow.repos`) and the transaction (`uow.run`) get two different objects, built from the
same mocks.

| TC id | What it checks now |
|---|---|
| TC240 | `uow.run` fails with an error, and `saveValues` passes that same error on. Before it was `knex.transaction` that failed |
| TC241 | The save step gets the repositories from `uow.run` (inside the transaction), and the form that is loaded after the save gets the ones from `uow.repos` (outside). Before it checked that the repository functions were called with and without `trx`. The test name still says "RepositoryFactories", since names are not changed |
| TC255 | `snapshotValues` is given its own separate set of repositories and only reads from that set, never from the normal ones |
| TC273 | `saveValuesInTransaction` is given its own separate set of repositories and reads the definitions and saves the values through that set only |

---

## 5. Still failing

| TC id | File |
|---|---|
| TC254 | nodePropertyService.test.ts |
| TC257 | nodePropertyService.test.ts |
