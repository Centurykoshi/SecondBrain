import { test, expect } from "@playwright/test";
test("selection and dragging stay silent, editing starts and leaving stops", async ({page:p}) => {
  await p.addInitScript(() => {
    localStorage.setItem("second-brain:voice-v1","on");
    document.addEventListener("DOMContentLoaded",()=>{document.body.dataset.starts="0";});
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {value:async()=>{
      const body=document.body;
      body.dataset.starts=String(Number(body.dataset.starts)+1);
      const c=new AudioContext(); await c.resume();
      const stream=c.createMediaStreamDestination().stream;
      const track=stream.getTracks()[0], stop=track.stop.bind(track);
      track.stop=()=>{body.dataset.stopped="yes";stop();};
      return stream;
    }});
  });
  await p.goto("/?profile"); await p.waitForFunction(()=>window.paperboard?.ready);
  await p.mouse.move(330,220);await p.mouse.down();await p.mouse.move(650,440,{steps:6});await p.mouse.up();
  await expect(p.locator("body")).toHaveAttribute("data-starts","1");
  await p.getByLabel("Type in selected area").fill("Test microphone");
  await p.keyboard.press("Control+Enter");
  await expect(p.locator("body")).toHaveAttribute("data-stopped","yes");
  await p.mouse.click(180,140);
  await p.mouse.click(348,234);
  await expect(p.getByLabel("Start dictation here")).toBeVisible();
  await p.mouse.move(348,234);await p.mouse.down();await p.mouse.move(430,300,{steps:8});await p.mouse.up();
  await p.waitForTimeout(450);
  await expect(p.locator("body")).toHaveAttribute("data-starts","1");
  await p.mouse.dblclick(430,300);
  await expect(p.getByLabel("Edit text",{exact:true})).toBeVisible();
  await expect(p.locator("body")).toHaveAttribute("data-starts","2");
});
test("microphone preferences persist on a phone", async ({page:p})=>{
  await p.setViewportSize({width:390,height:844});
  await p.goto("/?profile");await p.waitForFunction(()=>window.paperboard?.ready);
  await p.evaluate(()=>window.paperboard.menu("settings"));
  await p.getByRole("button",{name:"Microphone",exact:true}).click();
  await expect(p.getByLabel("Single-click existing text or notes")).not.toBeChecked();
  await p.getByLabel("Show live words when available").uncheck();
  await p.getByRole("radio",{name:"15 seconds"}).check();
  await p.reload();await p.waitForFunction(()=>window.paperboard?.ready);
  await p.evaluate(()=>window.paperboard.menu("settings"));
  await p.getByRole("button",{name:"Microphone",exact:true}).click();
  await expect(p.getByLabel("Show live words when available")).not.toBeChecked();
  await expect(p.getByRole("radio",{name:"15 seconds"})).toBeChecked();
});

test("input picker supports keyboard, device names and dismissal", async ({page:p})=>{
  await p.addInitScript(()=>Object.defineProperty(navigator.mediaDevices,"enumerateDevices",{value:async()=>[
    {kind:"audioinput",deviceId:"usb",label:"USB studio microphone with a long name"},
    {kind:"audioinput",deviceId:"desk",label:"Desk mic"}
  ]}));
  await p.goto("/?profile");await p.waitForFunction(()=>window.paperboard?.ready);
  await p.evaluate(()=>window.paperboard.menu("settings"));
  await p.getByRole("button",{name:"Microphone",exact:true}).click();
  await p.getByRole("button",{name:"System default"}).click();
  await expect(p.getByRole("option",{name:"Desk mic"})).toBeVisible();
  await p.keyboard.press("End");await p.keyboard.press("Enter");
  const picked=p.getByRole("button",{name:"Desk mic"});
  await expect(picked).toHaveAttribute("aria-expanded","false");
  await picked.click();
  await expect(p.getByRole("option",{name:"Desk mic"})).toHaveAttribute("aria-selected","true");
  await p.keyboard.press("Escape");
  await expect(picked).toBeFocused();
  await p.getByRole("button",{name:"Reset microphone preferences"}).click();
  await expect(p.getByRole("button",{name:"System default"})).toBeVisible();
});

test("silence stops the mic even with a legacy long timeout, focus alone does not restart it",async ({page:p})=>{
  await p.clock.install();
  await p.addInitScript(()=>{
    localStorage.setItem("second-brain:voice-v1","on");
    localStorage.setItem("second-brain:microphone-v1",JSON.stringify({seconds:300,live:false}));
    Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>{
      const body=document.body;
      body.dataset.starts=String(Number(body.dataset.starts||0)+1);
      const c=new AudioContext();
      await c.resume();
      const stream=c.createMediaStreamDestination().stream;
      const track=stream.getAudioTracks()[0], stop=track.stop.bind(track);
      track.stop=()=>{stop();body.dataset.trackState=track.readyState;};
      return stream;
    }});
  });
  await p.goto("/?profile");await p.waitForFunction(()=>window.paperboard?.ready);
  await p.mouse.move(330,220);await p.mouse.down();await p.mouse.move(650,440,{steps:6});await p.mouse.up();
  const listening=p.getByLabel("Listening · Turn off voice typing");
  await expect(listening).toBeVisible();
  await p.clock.fastForward(27000);
  await expect(listening).toBeVisible();
  await p.clock.fastForward(3100);
  const resume=p.getByLabel("Resume voice typing");
  await expect(resume).toBeVisible();
  await expect(p.locator("body")).toHaveAttribute("data-track-state","ended");
  await p.evaluate(()=>{window.dispatchEvent(new Event("blur"))});
  await p.waitForTimeout(150);
  await p.evaluate(()=>{window.dispatchEvent(new Event("focus"))});
  await p.waitForTimeout(450);
  await expect(p.locator("body")).toHaveAttribute("data-starts","1");
  await resume.click();
  await expect(listening).toBeVisible();
  await expect(p.locator("body")).toHaveAttribute("data-starts","2");
});
