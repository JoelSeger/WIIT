import { UnitOfWork } from "../config/db";
import { NotImplemented } from "../helper/errors";

export class TabService {
    constructor(private readonly uow: UnitOfWork) { }

    private generateKey(label: string, suffix?: number): string {
      const baseKey = label
        .toLowerCase()
        .trim()
        .split(" ").join("_")
        .split("å").join("a")
        .split("ä").join("a")
        .split("ö").join("o");

      return suffix && suffix >= 2 ? `${baseKey}_${suffix}` : baseKey;
    }

    private async createKey(label: string): Promise<string> {
        const baseKey = this.generateKey(label);
        let candidateKey = baseKey;
        let suffix = 2;

        while (await this.uow.repos.tabs.keyExists(candidateKey)) {
            candidateKey = `${baseKey}_${suffix}`;
            suffix += 1;
        }

        return candidateKey;
    }

    async createNodeTab() {
        throw new NotImplemented(`TabService function createNodeTab is not implemented yet!`);
    }

    async createStructureTab() {
        throw new NotImplemented(`TabService function createStructureTab is not implmeneted yet!`);
    }

    async createArchiveCreatorTab() {
        throw new NotImplemented(`TabService function createArchiveCreatorTab is not implemented yet!`)
    }
}
