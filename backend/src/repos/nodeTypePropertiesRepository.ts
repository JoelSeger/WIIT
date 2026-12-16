import { Knex } from "knex";
import { NodeTypeProperty } from "../models/property/nodeTypeProperty";
import { CrudRepository } from "./crudRepository";
import { NotImplemented } from "../helper/errors";

export class NodeTypePropertiesRepository extends CrudRepository<NodeTypeProperty> {
    constructor(knex: Knex) { super(knex, "node_type_properties") };

    async createProperty() {
        throw new NotImplemented("NodeTypePropertiesRepository function createProperty not implemented yet!");
    }

    async deleteProperty() {
        throw new NotImplemented("NodeTypePropertiesRepository function deleteProperty not implemented yet!");
    }

    async editProperty() {
        throw new NotImplemented("NodeTypePropertiesRepository function editProperty not implemented yet!");
    }
}
