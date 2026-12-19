import { Knex } from "knex"
import { PropertyOption } from "../models/property/propertyOption"
import { CrudRepository } from "./crudRepository"
import { NotFoundError } from "../helper/errors";

export class PropertyOptionsRepository extends CrudRepository<PropertyOption> {
    constructor(knex: Knex) { super(knex, "property_options") };

    async list(propertyDefinitionId: number): Promise<PropertyOption[]> {
        const rows = await this.qb()
            .where({ propertyDefinitionId: propertyDefinitionId })
            .select('*');

        if (!rows) throw new NotFoundError(`PropertyDefinition with id: ${propertyDefinitionId} did not have any options associated!`);

        return rows as PropertyOption[];
    }

    async createOption(option: Omit<PropertyOption, "id">): Promise<PropertyOption> {
        return await this.create(option);
    }

    async deleteOption(id: number): Promise<PropertyOption> {
        const [deleted] = await this.qb()
            .where({ id: id })
            .delete('*');

        return deleted as PropertyOption;
    }

    async editOption(optionId: number, edit: Partial<PropertyOption>): Promise<PropertyOption> {
        const [edited] = await this.qb()
            .where({ id: optionId })
            .update({ ...edit })
            .returning('*');

        return edited as PropertyOption;
    }
}
