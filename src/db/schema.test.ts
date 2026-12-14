import { describe, expect, it } from "vitest";
import { createInMemoryRepository } from "./repository";
import { DEFAULT_FRAME_ID } from "./schema";

describe("CerquicaRepository contract", () => {
  it("initializes default open-source frame settings with no hardcoded personal names", async () => {
    const repo = createInMemoryRepository();
    const settings = await repo.getSettings();
    expect(settings.frameId).toBe(DEFAULT_FRAME_ID);
    expect(settings.senderName).toBe("Tu persona");
    expect(settings.recipientLabel).toBe("casa");
    expect(settings.familyMembers).toEqual([]);
    expect(settings.setupCompleted).toBe(false);
    expect(settings.albumMode).toBe("slideshow");
    expect(settings.slideshowIntervalSec).toBe(25);
    expect(settings.reloadNonce).toBe(0);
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
      sizeBytes: 42000,
    });
    expect(syncVersion).toBe(2);
    expect(memory.sizeBytes).toBe(42000);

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

  it("isolates memories, settings, reactions, and shared media references across multiple frames", async () => {
    const repo = createInMemoryRepository();
    await repo.updateSettings({ senderName: "Juan", erasmusCity: "Varsovia" }, { bumpSync: false });

    const { frame: pareja, settings: parejaSettings } = await repo.createFrame({
      name: "Pareja",
      recipientLabel: "Laura",
    });
    expect(parejaSettings.senderName).toBe("Juan");
    expect(parejaSettings.erasmusCity).toBe("Varsovia");
    expect(parejaSettings.recipientLabel).toBe("Laura");
    expect(parejaSettings.setupCompleted).toBe(true);

    // Send same photo to both frames sharing mediaKey
    const created = await repo.createMemoriesForFrames([DEFAULT_FRAME_ID, pareja.id], {
      type: "photo",
      caption: "Juntos",
      mediaKey: "media/shared.webp",
      thumbKey: "thumbs/shared.jpg",
      mimeType: "image/webp",
      sizeBytes: 120_000,
    });
    expect(created.memories).toHaveLength(2);
    expect(await repo.countMediaKeyReferences("media/shared.webp")).toBe(2);
    expect(await repo.frameOwnsMediaKey(DEFAULT_FRAME_ID, "media/shared.webp")).toBe(true);
    expect(await repo.frameOwnsMediaKey(pareja.id, "media/shared.webp")).toBe(true);

    // Deleting from default frame leaves reference in pareja frame
    await repo.deleteMemory(created.memories[0].id);
    expect(await repo.countMediaKeyReferences("media/shared.webp")).toBe(1);
    expect(await repo.frameOwnsMediaKey(DEFAULT_FRAME_ID, "media/shared.webp")).toBe(false);
    expect(await repo.frameOwnsMediaKey(pareja.id, "media/shared.webp")).toBe(true);

    // Remote reload increments reloadNonce & syncVersion independently per frame
    const reload = await repo.triggerRemoteReload(pareja.id);
    expect(reload.reloadNonce).toBe(1);
    expect((await repo.getSettings(DEFAULT_FRAME_ID)).reloadNonce).toBe(0);

    // Default frame cannot be deleted; secondary frame can and returns orphan keys
    const failDel = await repo.deleteFrame(DEFAULT_FRAME_ID);
    expect(failDel.deleted).toBe(false);
    const okDel = await repo.deleteFrame(pareja.id);
    expect(okDel.deleted).toBe(true);
    expect(okDel.orphanMediaKeys).toContain("media/shared.webp");
  });
});
