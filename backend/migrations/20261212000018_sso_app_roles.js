/**
 * 018 – roles from the MAU login (SSO)
 *
 * The app registration in Entra has App roles. A user who is given one (through an AD group,
 * set up by MAU's IT) gets its value in the "roles" claim of the ID token. AuthService.login
 * looks each value up in ad_group_roles, the same way as an AD group name, so no code has to
 * know the role names.
 *
 * The values must match the App role values in Entra exactly. Which AD groups get which
 * App role is decided in Entra, not here.
 */
const ROWS = [
  { ad_group: 'Admin',  role: 'admin'  },
  { ad_group: 'Editor', role: 'editor' },
];

exports.up = async function (knex) {
  for (const row of ROWS) {
    const exists = await knex('ad_group_roles')
      .where(row).whereNull('structure_id').first();
    if (!exists) await knex('ad_group_roles').insert({ ...row, structure_id: null });
  }
};

exports.down = async function (knex) {
  for (const row of ROWS) {
    await knex('ad_group_roles').where(row).whereNull('structure_id').del();
  }
};
