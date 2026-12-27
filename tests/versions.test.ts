import { expect, test } from "vitest";
import { bump, cleanVersion, compareVersions, fromFileName } from "../src/versions";

test.each([
  ["mc1.21.1-0.6.5-fabric", "0.6.5"],
  ["0.6.5+mc1.21.1", "0.6.5"],
  ["v3.2.1", "3.2.1"],
  ["1.21.1-19.21.0.247", "19.21.0.247"],
  ["0.115.0+1.21.1", "0.115.0"],
  ["1.8.8+1.21.1-fabric", "1.8.8"],
  ["fabric-1.21.1-6.0.0-beta.2", "6.0.0-beta.2"],
  ["1.21.1", "1.21.1"],
  ["Fabric", "Fabric"],
  ["", ""],
])("clean %s", (from, to) => expect(cleanVersion(from, "1.21.1")).toBe(to));

test.each([
  ["sodium-fabric-0.6.5+mc1.21.1.jar", "Sodium", "0.6.5"],
  ["jei-1.21.1-fabric-19.21.0.247.jar", "JEI", "19.21.0.247"],
  ["fabric-api-0.115.0+1.21.1.jar", "Fabric API", "0.115.0"],
  ["mods/ModMenu-11.0.3.jar.disabled", "Mod Menu", "11.0.3"],
  ["iris-fabric-1.8.8%2Bmc1.21.1.jar", "Iris", "1.8.8"],
  ["Xaeros_Minimap_25.2.0_Fabric_1.21.jar", "Xaeros Minimap", "25.2.0"],
  ["create-1.20.1-0.5.1.f.jar", "Create", "0.5.1.f"],
  ["somemod.jar", "Somemod", ""],
])("read %s", (file, name, version) => expect(fromFileName(file, file.includes("1.20.1") ? "1.20.1" : "1.21.1")).toEqual({ name, version }));

test("order", () => {
  for (const [a, b] of [["1.9", "1.10"], ["1.0-beta.1", "1.0"], ["0.5.1.e", "0.5.1.f"], ["1.0", "1.0.1"], ["1.0-alpha", "1.0-beta"]]) {
    expect(compareVersions(a, b)).toBeLessThan(0);
    expect(compareVersions(b, a)).toBeGreaterThan(0);
  }
  expect(compareVersions("v1.0", "1.0.0")).toBe(0);
});

test("next versions", () => {
  expect(bump("1.2.3", "patch")).toBe("1.2.4");
  expect(bump("v1.2", "minor")).toBe("v1.3.0");
  expect(bump("1.2.3-beta", "major")).toBe("2.0.0");
  expect(bump("", "patch")).toBe("1.0.0");
});
