/**
 * 019 – clearer labels on two fields
 *
 * Kortbeskrivning was spelled "Kortbeskrivning" on verksamhetsområde, processgrupp and process,
 * but "Kort beskrivning" on handlingstyp. Now it is "Kort beskrivning" everywhere.
 *
 * "Publicera" in the Referenser table only publishes the reference (the row), not the node.
 * The label now says so, and a help text explains it.
 *
 * Labels can be edited in the admin UI, so a label is only changed if it still has the old
 * value from the seed. A label someone has edited is left alone.
 */
const CHANGES = [
  { key: 'kortbeskrivning',    from: 'Kortbeskrivning', to: 'Kort beskrivning' },
  {
    key: 'referens_publicera',
    from: 'Publicera',
    to: 'Publicera referens',
    help: 'Visar referensen för allmänheten. Påverkar inte om noden är publicerad.',
  },
];

exports.up = async function (knex) {
  for (const c of CHANGES) {
    const update = { label: c.to };
    if (c.help) update.help_text = c.help;
    await knex('property_definitions').where({ key: c.key, label: c.from }).update(update);

    // A node type whose own label is now the same as the field's label needs no override
    const field = await knex('property_definitions').where({ key: c.key }).first('id');
    if (field) {
      await knex('node_type_properties')
        .where({ property_definition_id: field.id, label_override: c.to })
        .update({ label_override: null });
    }
  }
};

exports.down = async function (knex) {
  for (const c of CHANGES) {
    const update = { label: c.from };
    if (c.help) update.help_text = null;
    await knex('property_definitions').where({ key: c.key, label: c.to }).update(update);
  }
};
