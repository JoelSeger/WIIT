/**
 Runs before each integration test file.
 config/db.ts builds its SQL Server connections from the knexfile as soon as it is imported,
 and the knexfile only has a 'development' setup. Jest sets NODE_ENV to 'test', so it is
 changed here. Nothing connects to SQL Server: the tests give every router an SQLite db.
 */
process.env.NODE_ENV = 'development';
