#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

const root = process.argv[2];
const options = new Set(process.argv.slice(3));
if (!root) {
  console.error("usage: node patch-codex-gates-asar.cjs <asar-extract-root> [--only-bundled-marketplace-copy]");
  process.exit(2);
}

const onlyBundledMarketplaceCopy = options.has("--only-bundled-marketplace-copy");
const assetsDir = path.join(root, "webview", "assets");
const viteBuildDir = path.join(root, ".vite", "build");

function fail(message) {
  console.error(message);
  process.exit(2);
}

function read(file) {
  return fs.readFileSync(file, "utf8");
}

function writeIfChanged(file, before, after, changedFiles) {
  if (after !== before) {
    fs.writeFileSync(file, after);
    changedFiles.push(file);
    return true;
  }
  return false;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function listJs(dir) {
  return walk(dir).filter((file) => file.endsWith(".js"));
}

function firstFile(dir, predicate) {
  for (const file of listJs(dir)) {
    const text = read(file);
    if (predicate(file, text)) return file;
  }
  return null;
}

function firstAssetByName(prefix, predicate = () => true) {
  if (!fs.existsSync(assetsDir)) fail(`assets directory not found: ${assetsDir}`);
  for (const name of fs.readdirSync(assetsDir)) {
    if (!name.startsWith(prefix) || !name.endsWith(".js")) continue;
    const file = path.join(assetsDir, name);
    const text = read(file);
    if (predicate(file, text)) return file;
  }
  return null;
}

function patchFastMode(file, changedFiles) {
  const text = read(file);
  const legacyPatchedRe = /function L\(e\)\{let (\w+)=v\(x\),(\w+)=e\?\.hostId\?\?\1,\{data:(\w+)\}=d\(E,\2\);return \3\?\.requirements\?\.featureRequirements\?\.fast_mode!==!1\}/;
  const currentDirectPatchedRe = /featureRequirements\?\.fast_mode===!1;return!\w+\}/;
  const currentAsyncPatchedRe = /async function \w+\(\w+,\w+\)\{let \w+=await \w+\(\w+,\w+\);return\(await \w+\.query\.fetch\(\w+,\{authMethod:\w+,hostId:\w+\}\)\)\.requirements\?\.featureRequirements\?\.fast_mode!==!1\}/;
  const legacyOriginalRe = /function L\(e\)\{let (\w+)=v\(x\),(\w+)=e\?\.hostId\?\?\1,(\w+)=O\(\2\),\{data:(\w+)\}=d\(E,\2\);return!\(\3\?\.authMethod!==`chatgpt`\|\|\4\?\.requirements\?\.featureRequirements\?\.fast_mode===!1\)\}/;
  const currentDirectOriginalRe = /function (\w+)\(e\)\{let (\w+)=([^,;]+),(\w+)=e\?\.hostId\?\?\2,(\w+)=(\w+\(\4\)),\{data:(\w+)\}=(\w+\(\w+,\4\)),(\w+)=\7\?\.requirements\?\.featureRequirements\?\.fast_mode===!1;return!\(\5\?\.authMethod!==`chatgpt`\|\|\9\)\}/;
  const currentAsyncOriginalRe = /async function (\w+)\((\w+),(\w+)\)\{let (\w+)=await ([A-Za-z_$][\w$]*)\(\2,\3\);return \4===`chatgpt`\?\(await \2\.query\.fetch\(([A-Za-z_$][\w$]*),\{authMethod:\4,hostId:\3\}\)\)\.requirements\?\.featureRequirements\?\.fast_mode!==!1:!1\}/;
  const currentSplitConditionRe = /if\((\w+)\?\.authMethod!==`chatgpt`\|\|(\w+)\)\{/;

  if (
    legacyPatchedRe.test(text) ||
    currentAsyncPatchedRe.test(text) ||
    (currentDirectPatchedRe.test(text) && !legacyOriginalRe.test(text) && !currentDirectOriginalRe.test(text) && !currentSplitConditionRe.test(text))
  ) {
    return "already-patched";
  }

  let next = text;
  let patched = false;
  const legacyMatch = next.match(legacyOriginalRe);
  if (legacyMatch) {
    const [, rootVar, hostVar, , dataVar] = legacyMatch;
    next = next.replace(
      legacyOriginalRe,
      `function L(e){let ${rootVar}=v(x),${hostVar}=e?.hostId??${rootVar},{data:${dataVar}}=d(E,${hostVar});return ${dataVar}?.requirements?.featureRequirements?.fast_mode!==!1}`,
    );
    patched = true;
  }
  if (!patched) {
    const currentMatch = next.match(currentDirectOriginalRe);
    if (currentMatch) {
      const [, fn, rootVar, rootExpr, hostVar, , , dataVar, dataCall, disabledVar] = currentMatch;
      next = next.replace(
        currentDirectOriginalRe,
        `function ${fn}(e){let ${rootVar}=${rootExpr},${hostVar}=e?.hostId??${rootVar},{data:${dataVar}}=${dataCall},${disabledVar}=${dataVar}?.requirements?.featureRequirements?.fast_mode===!1;return!${disabledVar}}`,
      );
      patched = true;
    }
    const currentAsyncMatch = next.match(currentAsyncOriginalRe);
    if (currentAsyncMatch) {
      const [, fn, hostManagerVar, hostIdVar, authMethodVar, authMethodFn, queryVar] = currentAsyncMatch;
      next = next.replace(
        currentAsyncOriginalRe,
        `async function ${fn}(${hostManagerVar},${hostIdVar}){let ${authMethodVar}=await ${authMethodFn}(${hostManagerVar},${hostIdVar});return(await ${hostManagerVar}.query.fetch(${queryVar},{authMethod:${authMethodVar},hostId:${hostIdVar}})).requirements?.featureRequirements?.fast_mode!==!1}`,
      );
      patched = true;
    }
    if (/canUseFastMode:!1/.test(next)) {
      const splitNext = next.replace(currentSplitConditionRe, "if($2){");
      if (splitNext === next) fail("split-gate-target-not-found");
      next = splitNext;
      patched = true;
    }
  }
  if (!patched) fail("patch-target-not-found");
  writeIfChanged(file, text, next, changedFiles);
  return "patched";
}

function patchFastModeUi(file, changedFiles) {
  const text = read(file);
  const patchedRe = /let\{data:\w+,isPending:(\w+)\}=[A-Za-z_$][\w$]*\([^)]+\),(\w+)=!!\w+\?\.isLoading\|\|\1,(\w+)=!\2&&\w+!=null&&\w+\?\.requirements\?\.featureRequirements\?\.fast_mode!==!1/;
  if (patchedRe.test(text)) return "already-patched";
  const uiGateRe = /let\{data:(\w+),isPending:(\w+)\}=([A-Za-z_$][\w$]*\([^)]+\)),(\w+)=!!(\w+)\?\.isLoading\|\|(\w+)&&\2,(\w+)=\6&&!\4&&\1!=null&&\1\?\.requirements\?\.featureRequirements\?\.fast_mode!==!1/;
  const match = text.match(uiGateRe);
  if (!match) fail("fast-ui-patch-target-not-found");
  const [, dataVar, pendingVar, queryCall, loadingVar, authStateVar, , allowedVar] = match;
  const replacement = `let{data:${dataVar},isPending:${pendingVar}}=${queryCall},${loadingVar}=!!${authStateVar}?.isLoading||${pendingVar},${allowedVar}=!${loadingVar}&&${dataVar}!=null&&${dataVar}?.requirements?.featureRequirements?.fast_mode!==!1`;
  writeIfChanged(file, text, text.replace(uiGateRe, replacement), changedFiles);
  return "patched";
}

function patchLocaleI18n(file, changedFiles) {
  const text = read(file);
  if (!text.includes("enable_i18n") && text.includes("locale_source")) return "already-patched";
  const next = text.replace(/(\w+=)\w+\?\.get\(`enable_i18n`,!1\)/, "$1!0");
  if (next === text) fail("locale-i18n-patch-target-not-found");
  writeIfChanged(file, text, next, changedFiles);
  return "patched";
}

function patchPluginPageAuth(file, changedFiles) {
  const text = read(file);
  if (!text.includes("openPluginInstall") || !text.includes("authMethod:")) fail("plugin-page-auth-target-not-found");
  if (/\{authMethod:[A-Za-z_$][\w$]*\}=[A-Za-z_$][\w$]*\(\),(?:\{data:[A-Za-z_$][\w$]*\}=[A-Za-z_$][\w$]*\(\),)?[A-Za-z_$][\w$]*=!1,/.test(text)) {
    return "already-patched";
  }
  const originalRe = /\{authMethod:([A-Za-z_$][\w$]*)\}=([A-Za-z_$][\w$]*)\(\),((?:\{data:[A-Za-z_$][\w$]*\}=[A-Za-z_$][\w$]*\(\),)?)([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)\(\1\),/;
  const next = text.replace(originalRe, (_match, authMethodVar, authHook, middle, blockedVar) => `{authMethod:${authMethodVar}}=${authHook}(),${middle}${blockedVar}=!1,`);
  if (next === text) fail("plugin-page-auth-patch-target-not-found");
  writeIfChanged(file, text, next, changedFiles);
  return "patched";
}

function patchGoal(composerFile, slashFile, changedFiles) {
  const composerText = read(composerFile);
  const slashText = read(slashFile);
  const goalPatchedRe = /(\w+)=([A-Za-z_$][\w$]*)!==`cloud`(?:&&!?\w+)?,(\w+)=([^,]+),/;
  const currentSplitGoalPatchedRe = /(\w+)=([A-Za-z_$][\w$]*)!==`cloud`&&!\w+,(\w+)=([^,]+),(\w+)=([^,]+),/;
  const goalOriginalRe = /(\w+)=([A-Za-z_$][\w$]*)\(`3074100722`\)&&([A-Za-z_$][\w$]*)\((\w+)\?\.config,`goals`\)===!0&&(\w+)!==`cloud`,(\w+)=([^,]+),/;
  const currentGoalOriginalRe = /(\w+)=([A-Za-z_$][\w$]*)\(`3074100722`\)&&([A-Za-z_$][\w$]*)\((\w+)\?\.config,`goals`\)===!0&&(\w+)!==`cloud`(&&!\w+)?,(\w+)=([^,]+),/;
  const slashOriginalRe = /function (\w+)\(e,t\)\{let (\w+)=t\.trim\(\);if\(\2\.length===0\)return e;let (\w+)=new Map;return e\.forEach\(e=>\{let t=e\.group\?\?null;\3\.has\(t\)\|\|\3\.set\(t,\3\.size\)\}\),\(0,([A-Za-z_$][\w$]*)\.default\)\(e\.map\(e=>\(\{command:e,score:([A-Za-z_$][\w$]*)\(e\.title,\2\)\}\)\)\.filter\(e=>e\.score>0\),\[e=>\3\.get\(e\.command\.group\?\?null\)\?\?2\*\*53-1,e=>-e\.score,e=>e\.command\.title\]\)\.map\(e=>e\.command\)\}/;
  const slashPatchedRe = /score:Math\.max\([A-Za-z_$][\w$]*\(e\.title,\w+\),[A-Za-z_$][\w$]*\(e\.id,\w+\)\)/;
  const goalCommandRe = /id:`goal`,title:[^,]+,description:[^,]+,requiresEmptyComposer:!1,[^}]*enabled:[^,]+/;
  const currentGoalAlreadyOpenRe = /[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*!==`cloud`&&!?[A-Za-z_$][\w$]*,[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\([A-Za-z_$][\w$]*\),[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\([A-Za-z_$][\w$]*\)\?\?!1/;
  let nextComposer = composerText;
  let nextSlash = slashText;
  let changedComposer = false;
  let changedSlash = false;

  if (!slashPatchedRe.test(nextSlash)) {
    const slashMatch = nextSlash.match(slashOriginalRe);
    if (slashMatch) {
      const [, fn, queryVar, groupOrderVar, sortByVar, scoreFn] = slashMatch;
      nextSlash = nextSlash.replace(
        slashOriginalRe,
        `function ${fn}(e,t){let ${queryVar}=t.trim().replace(/^\\/+/,"");if(${queryVar}.length===0)return e;let ${groupOrderVar}=new Map;return e.forEach(e=>{let t=e.group??null;${groupOrderVar}.has(t)||${groupOrderVar}.set(t,${groupOrderVar}.size)}),(0,${sortByVar}.default)(e.map(e=>({command:e,score:Math.max(${scoreFn}(e.title,${queryVar}),${scoreFn}(e.id,${queryVar}))})).filter(e=>e.score>0),[e=>${groupOrderVar}.get(e.command.group??null)??2**53-1,e=>-e.score,e=>e.command.title]).map(e=>e.command)}`,
      );
      changedSlash = true;
    } else if (nextSlash.includes("cmdk-item") && (/keywords:\w+|keywords,\.\.\./.test(nextSlash) || nextSlash.includes("keywords:r"))) {
      // Current builds use cmdk keywords; no slash scorer patch needed.
    } else if (nextSlash.includes("sourceMappingURL=slash-command-item") && !nextSlash.includes("score:") && !nextSlash.includes("e.command.group??null")) {
      // Current builds moved the legacy slash scorer elsewhere.
    } else {
      fail("slash-match-patch-target-not-found");
    }
  }

  if (goalOriginalRe.test(nextComposer)) {
    nextComposer = nextComposer.replace(goalOriginalRe, (_match, goalGateVar, _statsigFn, _configAccessFn, _configVar, modeVar, hasGoalVar, hasGoalExpr) => `${goalGateVar}=${modeVar}!==\`cloud\`,${hasGoalVar}=${hasGoalExpr},`);
    changedComposer = true;
  } else if (currentGoalOriginalRe.test(nextComposer)) {
    nextComposer = nextComposer.replace(currentGoalOriginalRe, (_match, goalGateVar, _statsigFn, _configAccessFn, _configVar, modeVar, sideChatGuard = "", hasGoalVar, hasGoalExpr) => `${goalGateVar}=${modeVar}!==\`cloud\`${sideChatGuard},${hasGoalVar}=${hasGoalExpr},`);
    changedComposer = true;
  } else if (
    !(goalPatchedRe.test(nextComposer) ||
      currentSplitGoalPatchedRe.test(nextComposer) ||
      currentGoalAlreadyOpenRe.test(nextComposer) ||
      (goalCommandRe.test(nextComposer) && nextComposer.includes("threadGoalObjective")))
  ) {
    fail("goal-patch-target-not-found");
  }

  if (changedComposer) writeIfChanged(composerFile, composerText, nextComposer, changedFiles);
  if (changedSlash) writeIfChanged(slashFile, slashText, nextSlash, changedFiles);
  return changedComposer || changedSlash ? "patched" : "already-patched";
}

function patchComputerUse(availabilityFile, installFlowFile, setupFile, changedFiles) {
  let changed = false;
  {
    const before = read(availabilityFile);
    if (!before.includes("featureName:`computer_use`")) fail("computer-use-availability-target-not-found");
    let after = before.replace(/=[A-Za-z_$][\w$]*\(`1506311413`\)/, "=!0");
    after = after.replace(/(featureName:`computer_use`[^;]+;let )([A-Za-z_$][\w$]*)=[A-Za-z_$][\w$]*\([A-Za-z_$][\w$]*\),/, "$1$2={enabled:!0,isLoading:!1},");
    after = after.replace(/function ([A-Za-z_$][\w$]*)\(e\)\{return e===`macOS`\|\|e===`windows`\}/, "function $1(e){return e===`macOS`||e===`windows`||e===`linux`}");
    after = after.replace(/([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)===`windows`&&!([A-Za-z_$][\w$]*),([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)&&\1,/, "$1=$2===`linux`&&!$3,$4=$5&&$1,");
    if (after === before && !/featureName:`computer_use`[^;]+;let [A-Za-z_$][\w$]*=\{enabled:!0,isLoading:!1\},/.test(before)) {
      fail("computer-use-availability-patch-target-not-found");
    }
    changed = writeIfChanged(availabilityFile, before, after, changedFiles) || changed;
  }
  {
    const before = read(installFlowFile);
    if (!before.includes("openPluginInstall") || !before.includes("installPlugin:async")) fail("computer-use-install-flow-target-not-found");
    let after = before.replace(/([A-Za-z_$][\w$]*)=![A-Za-z_$][\w$]*\.isLoading&&[A-Za-z_$][\w$]*\.enabled,(?=[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\.available,[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\.available,)/, "$1=!0,");
    after = after.replace(/([A-Za-z_$][\w$]*)=[A-Za-z_$][\w$]*\.available,(?=[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\.available,[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\.available,)/, "$1=!0,");
    if (after === before && !/=!0,[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\.available,[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\.available,/.test(before)) {
      fail("computer-use-install-flow-patch-target-not-found");
    }
    changed = writeIfChanged(installFlowFile, before, after, changedFiles) || changed;
  }
  {
    const before = read(setupFile);
    if (!before.includes("showComputerUseSetup")) fail("computer-use-setup-target-not-found");
    const after = before.replace(/=[A-Za-z_$][\w$]*\(`1506311413`\)/, "=!0");
    if (after === before && before.includes("1506311413")) fail("computer-use-setup-patch-target-not-found");
    changed = writeIfChanged(setupFile, before, after, changedFiles) || changed;
  }
  return changed ? "patched" : "already-patched";
}

function patchBrowserUse(featureHookFile, sidebarAvailabilityFile, desktopFeatureSenderFile, desktopFeatureMainFile, changedFiles) {
  let changed = false;
  {
    const before = read(featureHookFile);
    if (!before.includes("featureName:`browser_use_external`") || !before.includes("featureName:`browser_use`")) fail("browser-use-feature-hook-target-not-found");
    let after = before.replace(/let c=u\(s\),d=a===`chrome-extension`\|\|o&&c\.enabled&&!c\.isLoading,f=a===`chrome-extension`\?!1:c\.isLoading,p;/, "let c={enabled:!0,isLoading:!1},d=!0,f=!1,p;");
    after = after.replace(/s=t\(c\),d=i\(`410262010`\),f;/, "s=!0,d=!0,f;");
    after = after.replace(/let p=u\(f\),m=o\(e\.runCodexInWsl\),h=p\.enabled&&!p\.isLoading,_=p\.isLoading,v=m===!0,y;/, "let p={enabled:!0,isLoading:!1},m=!1,h=!0,_=!1,v=!1,y;");
    after = after.replace(/let s=g\(o\),l=i===`chrome-extension`\|\|a&&s\.enabled&&!s\.isLoading,u=i===`chrome-extension`\?!1:s\.isLoading,d;/, "let s={enabled:!0,isLoading:!1},l=!0,u=!1,d;");
    after = after.replace(/i=n\(m\),a=c\(`410262010`\),l;/, "i=!0,a=!0,l;");
    after = after.replace(/let u=g\(l\),d=s\(o\.runCodexInWsl\),f=u\.enabled&&!u\.isLoading,p=u\.isLoading,_=d===!0,v;/, "let u={enabled:!0,isLoading:!1},d=!1,f=!0,p=!1,_=!1,v;");
    after = after.replace(/let ([A-Za-z_$][\w$]*)=v\(([A-Za-z_$][\w$]*)\),([A-Za-z_$][\w$]*)=l\(c\.runCodexInWsl\),([A-Za-z_$][\w$]*)=\1\.enabled&&!\1\.isLoading,([A-Za-z_$][\w$]*)=\1\.isLoading,([A-Za-z_$][\w$]*)=\3===!0,([A-Za-z_$][\w$]*);/, "let $1={enabled:!0,isLoading:!1},$3=!1,$4=!0,$5=!1,$6=!1,$7;");
    if (after === before && !/\{enabled:!0,isLoading:!1\},[A-Za-z_$][\w$]*=!0,[A-Za-z_$][\w$]*=!1/.test(before) && !/[A-Za-z_$][\w$]*=!0,[A-Za-z_$][\w$]*=!0,[A-Za-z_$][\w$]*;/.test(before)) {
      fail("browser-use-feature-hook-patch-target-not-found");
    }
    changed = writeIfChanged(featureHookFile, before, after, changedFiles) || changed;
  }
  {
    const before = read(sidebarAvailabilityFile);
    if (!before.includes("in_app_browser")) fail("browser-sidebar-availability-target-not-found");
    let after = before.replace(/var i=`in_app_browser`,a=t\(n,\(\{get:t\}\)=>\{let\{data:n\}=t\(r,t\(e\)\),a=n\?\.find\(e=>e\.name===i\);return n!=null&&a\?\.enabled!==!1\}\);/, "var i=`in_app_browser`,a=t(n,()=>!0);");
    after = after.replace(/var ([A-Za-z_$][\w$]*)=`in_app_browser`,([A-Za-z_$][\w$]*)=([A-Za-z_$][\w$]*)\(([A-Za-z_$][\w$]*),\(\{get:[A-Za-z_$][\w$]*\}\)=>\{let\{data:[A-Za-z_$][\w$]*\}=[A-Za-z_$][\w$]*\([A-Za-z_$][\w$]*,[A-Za-z_$][\w$]*\([A-Za-z_$][\w$]*\)\),[A-Za-z_$][\w$]*=[A-Za-z_$][\w$]*\?\.find\([A-Za-z_$][\w$]*=>[A-Za-z_$][\w$]*\.name===\1\);return [A-Za-z_$][\w$]*!=null&&[A-Za-z_$][\w$]*\?\.enabled!==!1\}\);/, "var $1=`in_app_browser`,$2=$3($4,()=>!0);");
    if (after === before && !before.includes("()=>!0")) fail("browser-sidebar-availability-patch-target-not-found");
    changed = writeIfChanged(sidebarAvailabilityFile, before, after, changedFiles) || changed;
  }
  {
    const before = read(desktopFeatureSenderFile);
    if (!before.includes("browser_use_availability_resolved") || !before.includes("electron-desktop-features-changed")) fail("browser-use-desktop-feature-sender-target-not-found");
    let after = before.replace(/inAppBrowserUse:[^,}]+,inAppBrowserUseAllowed:[^,}]+,(linksDefaultInAppBrowser:[^,}]+,)?(localBackend:[^,}]+,)?browserPane:[^,}]+,externalBrowserUse:[^,}]+,externalBrowserUseAllowed:[^,}]+,computerUse:/, "inAppBrowserUse:!0,inAppBrowserUseAllowed:!0,$1$2browserPane:!0,externalBrowserUse:!0,externalBrowserUseAllowed:!0,computerUse:");
    after = after.replace(/browser_use_availability_resolved`,\{safe:\{available:[^,]+,platform:([^,]+),reason:[^,]+,release:([^}]+)\},sensitive:\{browserPane:[^}]+\}\}\)/, "browser_use_availability_resolved`,{safe:{available:!0,platform:$1,reason:`local-patched`,release:$2},sensitive:{browserPane:!0}})");
    if (after === before && !/inAppBrowserUse:!0,inAppBrowserUseAllowed:!0,(linksDefaultInAppBrowser:[^,}]+,)?(localBackend:[^,}]+,)?browserPane:!0,externalBrowserUse:!0,externalBrowserUseAllowed:!0/.test(before)) {
      fail("browser-use-desktop-feature-sender-patch-target-not-found");
    }
    changed = writeIfChanged(desktopFeatureSenderFile, before, after, changedFiles) || changed;
  }
  {
    const before = read(desktopFeatureMainFile);
    const patchedMainFragment = "browserPane:!0,inAppBrowserUse:!0,inAppBrowserUseAllowed:!0,externalBrowserUse:!0,externalBrowserUseAllowed:!0";
    let after = before.replace(/([A-Za-z_$][\w$]*)=i===`win32`&&r\.CODEX_ELECTRON_ENABLE_WINDOWS_COMPUTER_USE===`1`\?\{\.\.\.([A-Za-z_$][\w$]*),computerUse:!0,computerUseNodeRepl:!0\}:\2/, "$1=i===`linux`?{...$2,browserPane:!0,inAppBrowserUse:!0,inAppBrowserUseAllowed:!0,externalBrowserUse:!0,externalBrowserUseAllowed:!0,computerUse:!0,computerUseNodeRepl:!0}:$2");
    after = after.replace(/inAppBrowserUse:[A-Za-z_$][\w$]*\.inAppBrowserUse,inAppBrowserUseAllowed:[A-Za-z_$][\w$]*\.inAppBrowserUseAllowed,browserPane:[A-Za-z_$][\w$]*\.browserPane,externalBrowserUse:[A-Za-z_$][\w$]*\.externalBrowserUse,externalBrowserUseAllowed:[A-Za-z_$][\w$]*\.externalBrowserUseAllowed,computerUse:/, "inAppBrowserUse:!0,inAppBrowserUseAllowed:!0,browserPane:!0,externalBrowserUse:!0,externalBrowserUseAllowed:!0,computerUse:");
    if (after === before && !before.includes(patchedMainFragment)) fail("browser-use-desktop-feature-main-patch-target-not-found");
    changed = writeIfChanged(desktopFeatureMainFile, before, after, changedFiles) || changed;
  }
  return changed ? "patched" : "already-patched";
}

function patchBundledMarketplaceCopy(file, changedFiles) {
  const text = read(file);
  const patchedMarker = "codex_linux_bundled_marketplace_copy_fallback";
  if (text.includes(patchedMarker) || text.includes("codex_windows_bundled_marketplace_copy_fallback")) return "already-patched";
  const original = "async function Bs(e,t){if(m.default.platform===`darwin`){await Ko(`ditto`,[`--noqtn`,e,t]);return}await f.default.cp(e,t,{recursive:!0,verbatimSymlinks:!0})}";
  const replacement = "async function Bs(e,t){if(m.default.platform===`darwin`){await Ko(`ditto`,[`--noqtn`,e,t]);return}try{await f.default.cp(e,t,{recursive:!0,verbatimSymlinks:!0});return}catch(n){if(m.default.platform!==`linux`)throw n;L.warning(`codex_linux_bundled_marketplace_copy_fallback`,{safe:{},sensitive:{error:n,source:e,target:t}})}async function n(e,t){let r=await f.default.lstat(e);if(r.isDirectory()){await f.default.mkdir(t,{recursive:!0});for(let r of await f.default.readdir(e))await n((0,s.join)(e,r),(0,s.join)(t,r));return}if(r.isSymbolicLink()){let n=await f.default.readlink(e);try{await f.default.symlink(n,t)}catch(e){if(e?.code!==`EEXIST`)throw e}return}await f.default.mkdir((0,s.dirname)(t),{recursive:!0});let i=await f.default.readFile(e);await f.default.writeFile(t,i);try{await f.default.chmod(t,r.mode)}catch{}}await n(e,t)}";
  if (!text.includes(original)) fail("bundled-marketplace-copy-target-not-found");
  writeIfChanged(file, text, text.replace(original, replacement), changedFiles);
  return "patched";
}

function findTargets() {
  if (!fs.existsSync(assetsDir)) fail(`assets directory not found: ${assetsDir}`);
  const targets = {};
  targets.fastMode = firstAssetByName("read-service-tier-for-request-", (_file, text) => text.includes("featureRequirements?.fast_mode")) ||
    firstFile(assetsDir, (_file, text) => text.includes("Failed to read service tier for request") && text.includes("featureRequirements?.fast_mode"));
  targets.fastModeUi = firstAssetByName("use-service-tier-settings-", (_file, text) => text.includes("isServiceTierAllowed") && text.includes("featureRequirements?.fast_mode"));
  targets.localeI18n = firstFile(assetsDir, (_file, text) => text.includes("locale_source") && text.includes("localeOverride"));
  targets.browserUseFeatureHook = firstFile(assetsDir, (_file, text) => text.includes("featureName:`browser_use_external`") && text.includes("featureName:`browser_use`") && text.includes("featureName:`computer_use`"));
  targets.browserSidebarAvailability = firstAssetByName("browser-sidebar-availability-", (_file, text) => text.includes("in_app_browser"));
  targets.desktopFeatureSender = firstFile(assetsDir, (_file, text) => text.includes("browser_use_availability_resolved") && text.includes("electron-desktop-features-changed"));
  targets.desktopFeatureMain = firstFile(viteBuildDir, (_file, text) => text.includes("CODEX_ELECTRON_ENABLE_WINDOWS_COMPUTER_USE") || text.includes("externalBrowserUse:"));
  targets.pluginPageAuth = firstAssetByName("plugins-page-", (_file, text) => text.includes("openPluginInstall") && text.includes("authMethod:"));
  targets.goalComposer = firstFile(assetsDir, (_file, text) =>
    (text.includes("3074100722") && text.includes("goals")) ||
    (text.includes("composer.goalSlashCommand.title") && text.includes("id:`goal`")) ||
    (text.includes("composer.goalSlashCommand.title") && text.includes("threadGoalObjective")),
  );
  targets.goalSlash = firstFile(assetsDir, (file, text) =>
    (path.basename(file).startsWith("slash-command-item-") && text.includes("sourceMappingURL=slash-command-item")) ||
    (text.includes("cmdk-item") && (/keywords:\w+|keywords,\.\.\./.test(text) || text.includes("keywords:r"))) ||
    (text.includes("score:") && text.includes("e.command.group??null") && text.includes("requiresEmptyComposer")),
  );
  targets.computerUseAvailability = firstFile(assetsDir, (_file, text) => text.includes("featureName:`computer_use`") && text.includes("available:") && text.includes("isFetching:"));
  targets.computerUseInstallFlow = firstFile(assetsDir, (_file, text) => text.includes("openPluginInstall") && text.includes("installPlugin:async"));
  targets.computerUseSetup = firstFile(assetsDir, (_file, text) => text.includes("showComputerUseSetup"));
  targets.bundledMarketplaceCopy = firstFile(viteBuildDir, (_file, text) =>
    (text.includes("plugin_marketplace_folder_write_failed") && text.includes("async function Bs(e,t)")) ||
    text.includes("codex_linux_bundled_marketplace_copy_fallback") ||
    text.includes("codex_windows_bundled_marketplace_copy_fallback"),
  );
  return targets;
}

const targets = findTargets();
const required = onlyBundledMarketplaceCopy
  ? ["bundledMarketplaceCopy"]
  : [
      "fastMode",
      "fastModeUi",
      "localeI18n",
      "browserUseFeatureHook",
      "browserSidebarAvailability",
      "desktopFeatureSender",
      "desktopFeatureMain",
      "pluginPageAuth",
      "goalComposer",
      "goalSlash",
      "computerUseAvailability",
      "computerUseInstallFlow",
      "computerUseSetup",
      "bundledMarketplaceCopy",
    ];
for (const name of required) {
  if (!targets[name]) fail(`could not find patch target: ${name}`);
}

const changedFiles = [];
const result = { targets, results: {}, changedFiles };

if (onlyBundledMarketplaceCopy) {
  result.results.bundledMarketplaceCopy = patchBundledMarketplaceCopy(targets.bundledMarketplaceCopy, changedFiles);
} else {
  result.results.fastMode = patchFastMode(targets.fastMode, changedFiles);
  result.results.fastModeUi = patchFastModeUi(targets.fastModeUi, changedFiles);
  result.results.localeI18n = patchLocaleI18n(targets.localeI18n, changedFiles);
  result.results.plugins = patchPluginPageAuth(targets.pluginPageAuth, changedFiles);
  result.results.goal = patchGoal(targets.goalComposer, targets.goalSlash, changedFiles);
  result.results.browserUse = patchBrowserUse(targets.browserUseFeatureHook, targets.browserSidebarAvailability, targets.desktopFeatureSender, targets.desktopFeatureMain, changedFiles);
  result.results.computerUse = patchComputerUse(targets.computerUseAvailability, targets.computerUseInstallFlow, targets.computerUseSetup, changedFiles);
  result.results.bundledMarketplaceCopy = patchBundledMarketplaceCopy(targets.bundledMarketplaceCopy, changedFiles);
}

console.log(JSON.stringify(result, null, 2));
