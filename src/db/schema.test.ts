import { describe, expect, it } from "vitest";
import { createInMemoryRepository } from "./repository";

describe("CerquicaRepository contract", () => {
  it("initializes default open-source frame settings with no hardcoded personal names", async () => {
    const repo = createInMemoryRepository();
    const settings = await repo.getSettings();
    expect(settings.senderName).toBe("Tu persona");
    expect(settings.recipientLabel).toBe("casa");
    expect(settings.familyMembers).toEqual([]);
    expect(settings.setupCompleted).toBe(false);
    expect(settings.albumMode).toBe("slideshow");
    expect(settings.slideshowIntervalSec).toBe(25);
    expect(settings.syncVersion).toBe(1);
    expect(settings.welcomeOpenedAt).toBeNull();
  });

  it("increments syncVersion on create/update/delete memory and clears pinnedMemoryId on delete", async () => {
    const repo = createInMemoryRepository();
    const { memory, syncVersion } = await repo.createMemory({
      type: "photo",
      caption: "Hola",
      location: "Praga",
      locationLat: 50.0755,
      locationLon: 14.4378,
      mediaKey: "media/1.webp",
      thumbKey: "thumbs/1.jpg",
      mimeType: "image/webp",
    });
    expect(syncVersion).toBe(2);

    const updated = await repo.updateMemory(memory.id, { caption: "Hola editado" });
    expect(updated.memory?.caption).toBe("Hola editado");
    expect(updated.syncVersion).toBe(3);

    await repo.updateSettings({ albumMode: "pinned", pinnedMemoryId: memory.id }, { bumpSync: false });
    const del = await repo.deleteMemory(memory.id);
    expect(del.deleted?.id).toBe(memory.id);
    expect(del.syncVersion).toBe(4);
    const after = await repo.getSettings();
    expect(after.pinnedMemoryId).toBeNull();
    expect(after.albumMode).toBe("slideshow");
  });

  it("does not increment syncVersion on markMemorySeen or markWelcomeOpened", async () => {
    const repo = createInMemoryRepository();
    const { memory, syncVersion } = await repo.createMemory({ type: "note", caption: "Buenos días" });
    const seen = await repo.markMemorySeen(memory.id);
    expect(seen?.seenAt).not.toBeNull();
    await repo.markWelcomeOpened();
    const settings = await repo.getSettings();
    expect(settings.syncVersion).toBe(syncVersion);
    expect(settings.welcomeOpenedAt).not.toBeNull();
  });

  it("records reactions with optional fromMember and enforces push cooldown slot", async () => {
    const repo = createInMemoryRepository();
    const reaction = await repo.createReaction({ kind: "miss_you", fromMember: "Mamá" });
    expect(reaction.fromMember).toBe("Mamá");
    const list = await repo.listRecentReactions(10);
    expect(list).toHaveLength(1);

    expect(await repo.tryClaimPushSlot(60)).toBe(true);
    expect(await repo.tryClaimPushSlot(60)).toBe(false);
  });
});
