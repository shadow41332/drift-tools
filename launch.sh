#!/bin/bash
# launcher v2
PACKAGE="com.nullpoint.game"
APPSAFETY_PKG="com.oculus.appsafety"
FRIDA_BIN="frida-inject"
QUEST_TMP="/data/local/tmp"

RED='\033[0;31m'; GREEN='\033[0;32m'
YELLOW='\033[1;33m'; CYAN='\033[0;36m'
ORANGE='\033[38;5;208m'; NC='\033[0m'

echo -e "${ORANGE}==============================${NC}"
echo -e "${ORANGE}  v26 launcher${NC}"
echo -e "${ORANGE}==============================${NC}"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ASSETS_DIR="$SCRIPT_DIR/assets"

APPSAFETY_JS="" ; ROOT_HIDE_JS="" ; HOOKS_JS="" ; FRIDA_FILE=""
for dir in "$ASSETS_DIR" "$SCRIPT_DIR"; do
    [ -f "$dir/appsafety.js" ] && APPSAFETY_JS="$dir/appsafety.js"
    [ -f "$dir/root_hide.js" ] && ROOT_HIDE_JS="$dir/root_hide.js"
    [ -f "$dir/np_hooks.js" ] && HOOKS_JS="$dir/np_hooks.js"
    [ -f "$dir/$FRIDA_BIN" ] && FRIDA_FILE="$dir/$FRIDA_BIN"
done
for dir in "$SCRIPT_DIR/../jollys-loader/assets" "$SCRIPT_DIR/../od-root-bypass" "$HOME"; do
    [ -f "$dir/$FRIDA_BIN" ] && [ -z "$FRIDA_FILE" ] && FRIDA_FILE="$dir/$FRIDA_BIN"
done

MISSING=""
[ -z "$APPSAFETY_JS" ] && MISSING="$MISSING appsafety.js"
[ -z "$HOOKS_JS" ] && MISSING="$MISSING np_hooks.js"
[ -z "$FRIDA_FILE" ] && MISSING="$MISSING frida-inject"
if [ -n "$MISSING" ]; then
    echo -e "${RED}Missing:$MISSING${NC}"; exit 1
fi

# bundle
echo -e "\n${YELLOW}[1/4] Building bundle...${NC}"
BUNDLE="/tmp/jl_np_bundle.js"
: > "$BUNDLE"
[ -n "$ROOT_HIDE_JS" ] && { cat "$ROOT_HIDE_JS" >> "$BUNDLE"; printf '\n'; }
printf '\n;(function(){\n' >> "$BUNDLE"
cat "$HOOKS_JS" >> "$BUNDLE"
printf '\n})();\n' >> "$BUNDLE"
echo -e "${GREEN}Bundle: $(wc -c < "$BUNDLE" | tr -d ' ') bytes${NC}"

# checks
echo -e "\n${YELLOW}[2/4] Checking device...${NC}"
adb devices | grep -q "device$" || { echo -e "${RED}No Quest.${NC}"; exit 1; }
adb shell "su -c 'id'" 2>/dev/null | grep -q "uid=0" || { echo -e "${RED}No root.${NC}"; exit 1; }
adb shell "pm path $PACKAGE" >/dev/null 2>&1 || { echo -e "${RED}Game not installed.${NC}"; exit 1; }
echo -e "${GREEN}OK${NC}"

# push + inject
echo -e "\n${YELLOW}[3/4] Pushing...${NC}"
QUEST_BIN="jl_rt"
adb push "$FRIDA_FILE" "$QUEST_TMP/$QUEST_BIN" 2>/dev/null
adb push "$APPSAFETY_JS" "$QUEST_TMP/jl_appsafety.js" 2>/dev/null
adb push "$BUNDLE" "$QUEST_TMP/jl_np_bundle.js" 2>/dev/null
adb shell "chmod 755 $QUEST_TMP/$QUEST_BIN"

APS_PID=$(adb shell "pidof $APPSAFETY_PKG" 2>/dev/null | tr -d '\r\n' | awk '{print $1}')
[ -n "$APS_PID" ] && adb shell "su -c '$QUEST_TMP/$QUEST_BIN -p $APS_PID -s $QUEST_TMP/jl_appsafety.js -R v8 -e'" 2>&1 | tail -1

echo -e "\n${YELLOW}[4/4] Launching...${NC}"
adb shell "am force-stop $PACKAGE" 2>/dev/null; sleep 1
adb shell "su -c 'pkill -f jl_rt'" 2>/dev/null
adb shell "su -c 'pkill -f frida-inject'" 2>/dev/null; sleep 0.5

adb shell "su -c '$QUEST_TMP/$QUEST_BIN -f $PACKAGE -s $QUEST_TMP/jl_np_bundle.js -R v8'" &
PID=$!; sleep 3

echo -e "\n${ORANGE}==============================${NC}"
echo -e "${GREEN}  INJECTED${NC}"
echo -e "${ORANGE}==============================${NC}"
echo ""
echo -e "  ${CYAN}ALWAYS ON:${NC}"
echo -e "    150 body damage"
echo -e "    headshot all zones"
echo -e "    laser aim (zero recoil)"
echo -e "    anti-cheat bypass"
echo -e "    discord auth bypass"
echo ""
echo -e "  ${CYAN}IN-GAME MENU (X=cycle Y=toggle):${NC}"
echo -e "    inf ammo, no reload, max credits"
echo -e "    speed+fly, full auto, rapid fire"
echo -e "    silent, max range, esp, god mode"
echo ""
echo -e "  ${CYAN}Ctrl+C to stop${NC}"
echo -e "${ORANGE}==============================${NC}"
wait $PID 2>/dev/null
