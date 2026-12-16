"""Writes the KLIPS shortcuts (unsigned); a Mac signs them: shortcuts sign --mode anyone.

KLIPS.shortcut         iOS 27 and newer: a-Shell works in the background, the shortcut waits for it
KLIPS-older.shortcut   iOS 26 and older: a-Shell opens, then starts the shortcut again ("klips-done")
"""
import pathlib
import plistlib
import sys
import uuid

SCRIPT = "https://raw.githubusercontent.com/Eumennn/Klips/ios-beta/ios/klips.py"
APP = "AsheKube.app.a-Shell-mini"
INPUT = {"Type": "ExtensionInput"}


class Shortcut:
    def __init__(self):
        self.actions = []

    def add(self, name, **p):
        p["UUID"] = str(uuid.uuid4()).upper()
        self.actions.append({"WFWorkflowActionIdentifier": name if name.startswith(APP) else "is.workflow.actions." + name,
                             "WFWorkflowActionParameters": p})
        return {"Type": "ActionOutput", "OutputUUID": p["UUID"], "OutputName": name.rsplit(".", 1)[-1]}

    def when(self, value, contains):
        group = str(uuid.uuid4()).upper()
        value = dict(value, Aggrandizements=[{"Type": "WFCoercionVariableAggrandizement",
                                             "CoercionItemClass": "WFStringContentItem"}])
        self.add("conditional", GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=99,   # contains
                 WFInput={"Type": "Variable", "Variable": attach(value)}, WFConditionalActionString=contains)
        return group

    def otherwise(self, group):
        self.add("conditional", GroupingIdentifier=group, WFControlFlowMode=1)

    def end(self, group):
        self.add("conditional", GroupingIdentifier=group, WFControlFlowMode=2)

    # the parts both shortcuts share
    def link(self):
        """The shared link as base64, so that nothing in it can be read as a command."""
        first = self.add("getitemfromlist", WFInput=attach(self.add("detect.link", WFInput=attach(INPUT))),
                         WFItemSpecifier="First Item")
        return self.add("base64encode", WFInput=attach(self.add("gettext", WFTextActionText=text(first))),
                        WFEncodeMode="Encode", WFBase64LineBreakMode="None")

    def hand_on(self, result):
        ok = self.when(result, "KLIPS-OK")
        clip = self.add(APP + ".GetFileIntent", fileName="klips.mp4", errorIfNotFound=True, copyFile=True, ShowWhenRun=False)
        self.add("share", WFInput=attach(clip))
        self.otherwise(ok)
        self.add("alert", WFAlertActionTitle="KLIPS", WFAlertActionMessage=text(result), WFAlertActionCancelButtonShown=False)
        self.end(ok)

    def save(self, path):
        path.write_bytes(plistlib.dumps({
            "WFWorkflowName": "KLIPS", "WFWorkflowClientVersion": "2606.0",
            "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900",
            "WFWorkflowIcon": {"WFWorkflowIconStartColor": 2846468607, "WFWorkflowIconGlyphNumber": 59511},
            "WFWorkflowTypes": ["ActionExtension"],
            "WFWorkflowInputContentItemClasses": ["WFURLContentItem", "WFStringContentItem", "WFRichTextContentItem"],
            "WFWorkflowNoInputBehavior": {"Name": "WFWorkflowNoInputBehaviorGetClipboard", "Parameters": {}},
            "WFWorkflowOutputContentItemClasses": [], "WFWorkflowHasShortcutInputVariables": True,
            "WFWorkflowImportQuestions": [], "WFWorkflowActions": self.actions}, fmt=plistlib.FMT_BINARY))


def attach(value):
    return {"Value": value, "WFSerializationType": "WFTextTokenAttachment"}


def text(*parts):
    out, places = "", {}
    for p in parts:
        if isinstance(p, dict):
            places["{%d, 1}" % len(out)] = p
            p = "\ufffc"
        out += p
    return {"Value": {"string": out, "attachmentsByRange": places}, "WFSerializationType": "WFTextTokenString"}


def command(flags, link):
    # fetched every time, so fixes reach everyone without adding the shortcut again
    return text("curl -sfL %s -o klips.py\npython3 klips.py %sb64:" % (SCRIPT, flags), link)


def newer():
    s = Shortcut()
    s.hand_on(s.add(APP + ".ExecuteLongCommandIntent", command=command("", s.link()), keepGoing=True, ShowWhenRun=False,
                    AppIntentDescriptor={"AppIntentIdentifier": "ExecuteLongCommandIntent", "BundleIdentifier": APP,
                                         "Name": "a-Shell mini", "TeamIdentifier": "VG8Z23C8YL"}))
    return s


def older():
    s = Shortcut()
    back = s.when(INPUT, "klips-done")
    result = s.add(APP + ".GetFileIntent", fileName="klips-result.txt", errorIfNotFound=True, copyFile=True, ShowWhenRun=False)
    s.hand_on(s.add("detect.text", WFInput=attach(result)))
    s.otherwise(back)
    s.add(APP + ".ExecuteCommandIntent", command=command("--back KLIPS ", s.link()), openWindow="open",
          keepGoing=True, ShowWhenRun=False)
    s.end(back)
    return s


if __name__ == "__main__":
    out = pathlib.Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    newer().save(out / "KLIPS.shortcut")
    older().save(out / "KLIPS-older.shortcut")