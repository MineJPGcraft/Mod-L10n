import { closeDb, getDb } from "./client";
import { normalizeGlossaryTerm } from "./glossary";
import { glossaryTerms } from "./schema";

interface SeedTerm {
  sourceText: string;
  targetText: string;
  domain: "vanilla" | "mod_common" | "ui" | "advancement" | "enchantment" | "biome";
  context?: string;
}

/**
 * Curated Minecraft Simplified Chinese (zh_cn) standard terminology seed set.
 * Follows Mojang official zh_cn & Minecraft Wiki standard translations.
 */
const STANDARD_MC_TERMS: SeedTerm[] = [
  // Vanilla Core Blocks & Items
  { sourceText: "Netherite", targetText: "下界合金", domain: "vanilla" },
  { sourceText: "Netherite Ingot", targetText: "下界合金锭", domain: "vanilla" },
  { sourceText: "Redstone", targetText: "红石", domain: "vanilla" },
  { sourceText: "Redstone Dust", targetText: "红石粉", domain: "vanilla" },
  { sourceText: "Redstone Repeater", targetText: "红石中继器", domain: "vanilla" },
  { sourceText: "Redstone Comparator", targetText: "红石比较器", domain: "vanilla" },
  { sourceText: "Obsidian", targetText: "黑曜石", domain: "vanilla" },
  { sourceText: "Crying Obsidian", targetText: "哭泣的黑曜石", domain: "vanilla" },
  { sourceText: "Deepslate", targetText: "深板岩", domain: "vanilla" },
  { sourceText: "Blackstone", targetText: "黑石", domain: "vanilla" },
  { sourceText: "Cobblestone", targetText: "圆石", domain: "vanilla" },
  { sourceText: "Stone Bricks", targetText: "石砖", domain: "vanilla" },
  { sourceText: "Crafting Table", targetText: "工作台", domain: "vanilla" },
  { sourceText: "Smithing Table", targetText: "锻造台", domain: "vanilla" },
  { sourceText: "Blast Furnace", targetText: "高炉", domain: "vanilla" },
  { sourceText: "Smoker", targetText: "烟熏炉", domain: "vanilla" },
  { sourceText: "Brewing Stand", targetText: "酿造台", domain: "vanilla" },
  { sourceText: "Enchanting Table", targetText: "附魔台", domain: "vanilla" },
  { sourceText: "Anvil", targetText: "铁砧", domain: "vanilla" },
  { sourceText: "Grindstone", targetText: "砂轮", domain: "vanilla" },
  { sourceText: "Hopper", targetText: "漏斗", domain: "vanilla" },
  { sourceText: "Dispenser", targetText: "发射器", domain: "vanilla" },
  { sourceText: "Dropper", targetText: "投掷器", domain: "vanilla" },
  { sourceText: "Piston", targetText: "活塞", domain: "vanilla" },
  { sourceText: "Sticky Piston", targetText: "黏性活塞", domain: "vanilla" },
  { sourceText: "Observer", targetText: "侦测器", domain: "vanilla" },
  { sourceText: "Beacon", targetText: "信标", domain: "vanilla" },
  { sourceText: "Conduit", targetText: "潮涌核心", domain: "vanilla" },
  { sourceText: "Shulker Box", targetText: "潜影盒", domain: "vanilla" },
  { sourceText: "Ender Chest", targetText: "末影箱", domain: "vanilla" },
  { sourceText: "Ender Pearl", targetText: "末影珍珠", domain: "vanilla" },
  { sourceText: "Eye of Ender", targetText: "末影之眼", domain: "vanilla" },
  { sourceText: "Blaze Rod", targetText: "烈焰棒", domain: "vanilla" },
  { sourceText: "Blaze Powder", targetText: "烈焰粉", domain: "vanilla" },
  { sourceText: "Ghast Tear", targetText: "恶魂之泪", domain: "vanilla" },
  { sourceText: "Nether Star", targetText: "下界之星", domain: "vanilla" },
  { sourceText: "Elytra", targetText: "鞘翅", domain: "vanilla" },
  { sourceText: "Totem of Undying", targetText: "不死图腾", domain: "vanilla" },
  { sourceText: "Trial Spawner", targetText: "试炼刷怪笼", domain: "vanilla" },
  { sourceText: "Heavy Core", targetText: "沉重核心", domain: "vanilla" },
  { sourceText: "Mace", targetText: "重锤", domain: "vanilla" },
  { sourceText: "Wind Charge", targetText: "风弹", domain: "vanilla" },
  { sourceText: "Amethyst Shard", targetText: "紫水晶碎片", domain: "vanilla" },
  { sourceText: "Sculk", targetText: "幽匿", domain: "vanilla" },
  { sourceText: "Sculk Sensor", targetText: "幽匿感测体", domain: "vanilla" },
  { sourceText: "Copper Ingot", targetText: "铜锭", domain: "vanilla" },
  { sourceText: "Raw Iron", targetText: "粗铁", domain: "vanilla" },
  { sourceText: "Raw Gold", targetText: "粗金", domain: "vanilla" },
  { sourceText: "Lapis Lazuli", targetText: "青金石", domain: "vanilla" },
  { sourceText: "Emerald", targetText: "绿宝石", domain: "vanilla" },
  { sourceText: "Quartz", targetText: "下界石英", domain: "vanilla" },
  { sourceText: "Glowstone", targetText: "荧石", domain: "vanilla" },
  { sourceText: "Soul Sand", targetText: "灵魂沙", domain: "vanilla" },
  { sourceText: "End Stone", targetText: "末地石", domain: "vanilla" },
  { sourceText: "Bedrock", targetText: "基岩", domain: "vanilla" },
  // Mobs & Dimensions
  { sourceText: "Overworld", targetText: "主世界", domain: "biome" },
  { sourceText: "The Nether", targetText: "下界", domain: "biome" },
  { sourceText: "The End", targetText: "末地", domain: "biome" },
  { sourceText: "Creeper", targetText: "苦力怕", domain: "vanilla" },
  { sourceText: "Enderman", targetText: "末影人", domain: "vanilla" },
  { sourceText: "Warden", targetText: "监守者", domain: "vanilla" },
  { sourceText: "Wither", targetText: "凋灵", domain: "vanilla" },
  { sourceText: "Ender Dragon", targetText: "末影龙", domain: "vanilla" },
  { sourceText: "Villager", targetText: "村民", domain: "vanilla" },
  { sourceText: "Illager", targetText: "灾厄村民", domain: "vanilla" },
  { sourceText: "Piglin", targetText: "猪灵", domain: "vanilla" },
  // Enchantments
  { sourceText: "Mending", targetText: "经验修补", domain: "enchantment" },
  { sourceText: "Unbreaking", targetText: "耐久", domain: "enchantment" },
  { sourceText: "Efficiency", targetText: "效率", domain: "enchantment" },
  { sourceText: "Fortune", targetText: "时运", domain: "enchantment" },
  { sourceText: "Silk Touch", targetText: "精准采集", domain: "enchantment" },
  { sourceText: "Sharpness", targetText: "锋利", domain: "enchantment" },
  { sourceText: "Looting", targetText: "抢夺", domain: "enchantment" },
  { sourceText: "Protection", targetText: "保护", domain: "enchantment" },
  { sourceText: "Feather Falling", targetText: "摔落缓冲", domain: "enchantment" },
  // Mod Common Terms
  { sourceText: "Ingot", targetText: "锭", domain: "mod_common" },
  { sourceText: "Nugget", targetText: "粒", domain: "mod_common" },
  { sourceText: "Ore", targetText: "矿石", domain: "mod_common" },
  { sourceText: "Dust", targetText: "粉", domain: "mod_common" },
  { sourceText: "Plate", targetText: "板", domain: "mod_common" },
  { sourceText: "Gear", targetText: "齿轮", domain: "mod_common" },
  { sourceText: "Rod", targetText: "棒", domain: "mod_common" },
  { sourceText: "Alloy", targetText: "合金", domain: "mod_common" },
  { sourceText: "Wrench", targetText: "扳手", domain: "mod_common" },
  { sourceText: "Fluid", targetText: "流体", domain: "mod_common" },
  { sourceText: "Tank", targetText: "储罐", domain: "mod_common" },
  { sourceText: "Conduit", targetText: "导管", domain: "mod_common", context: "tech mod transport" },
  { sourceText: "Cable", targetText: "线缆", domain: "mod_common" },
  { sourceText: "Pipe", targetText: "管道", domain: "mod_common" },
  { sourceText: "Generator", targetText: "发电机", domain: "mod_common" },
  { sourceText: "Crusher", targetText: "粉碎机", domain: "mod_common" },
  { sourceText: "Pulverizer", targetText: "磨粉机", domain: "mod_common" },
  { sourceText: "Smelter", targetText: "冶炼炉", domain: "mod_common" },
  { sourceText: "Quarry", targetText: "采石场", domain: "mod_common" },
  { sourceText: "Chunk Loader", targetText: "区块加载器", domain: "mod_common" },
  { sourceText: "Mana", targetText: "魔力", domain: "mod_common" },
  { sourceText: "Essence", targetText: "精华", domain: "mod_common" },
  { sourceText: "Rune", targetText: "符文", domain: "mod_common" },
  { sourceText: "Altar", targetText: "祭坛", domain: "mod_common" },
  { sourceText: "Ritual", targetText: "仪式", domain: "mod_common" },
  { sourceText: "Backpack", targetText: "背包", domain: "mod_common" },
  { sourceText: "Waystone", targetText: "指路石", domain: "mod_common" },
  { sourceText: "Tooltip", targetText: "提示框", domain: "ui" },
  { sourceText: "Keybind", targetText: "按键绑定", domain: "ui" },
  { sourceText: "Creative Tab", targetText: "创造模式物品栏", domain: "ui" },
  { sourceText: "Advancement", targetText: "进度", domain: "advancement" },
  { sourceText: "Durability", targetText: "耐久度", domain: "ui" },
  { sourceText: "Cooldown", targetText: "冷却时间", domain: "ui" },
  { sourceText: "Shift + Right Click", targetText: "潜行并右击", domain: "ui" },
  { sourceText: "Hold Shift for more info", targetText: "按住 Shift 查看更多信息", domain: "ui" },
];

async function seedGlossary() {
  const db = getDb();
  for (const term of STANDARD_MC_TERMS) {
    await db
      .insert(glossaryTerms)
      .values({
        sourceText: term.sourceText,
        sourceNormalized: normalizeGlossaryTerm(term.sourceText),
        targetText: term.targetText,
        domain: term.domain,
        context: term.context ?? null,
        glossaryVersion: "v1",
      })
      .onConflictDoNothing();
  }
  console.log(`[db:seed] seeded ${STANDARD_MC_TERMS.length} Minecraft standard terms.`);
  await closeDb();
}

seedGlossary().catch((err) => {
  console.error("[db:seed] failed:", err);
  process.exit(1);
});
