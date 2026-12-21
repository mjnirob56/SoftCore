const menuToggle=document.getElementById('menuToggle');const nav=document.getElementById('nav');menuToggle?.addEventListener('click',()=>nav.classList.toggle('open'));nav?.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>nav.classList.remove('open')));document.getElementById('year').textContent=new Date().getFullYear();
const form=document.getElementById('orderForm');const message=document.getElementById('formMessage');form?.addEventListener('submit',async e=>{e.preventDefault();message.textContent='Sending your inquiry…';message.className='form-message';const data=Object.fromEntries(new FormData(form).entries());try{const response=await fetch('/api/inquiries',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not submit.');message.textContent=result.message;form.reset();}catch(err){message.textContent=err.message+' You can also email limited.softcore@gmail.com.';message.className='form-message error';}});

// SoftCore AI chat: public endpoint; provider key stays on the server.
(()=>{
 const launcher=document.getElementById('scChatLauncher'), panel=document.getElementById('scChatPanel');
 const close=document.getElementById('scChatClose'), form=document.getElementById('scChatForm'), input=document.getElementById('scChatInput'), messages=document.getElementById('scChatMessages');
 if(!launcher||!panel)return;
 fetch('/api/chat/status').then(r=>r.json()).then(s=>{if(!s.enabled)launcher.hidden=true}).catch(()=>{});
 launcher.querySelector('button').addEventListener('click',()=>{panel.hidden=false;launcher.hidden=true;input.focus()});
 close.addEventListener('click',()=>{panel.hidden=true;launcher.hidden=false});
 function bubble(text,who){const el=document.createElement('div');el.className='sc-chat-bubble '+who;el.textContent=text;messages.appendChild(el);messages.scrollTop=messages.scrollHeight;return el}
 form.addEventListener('submit',async e=>{e.preventDefault();const message=input.value.trim();if(!message)return;input.value='';bubble(message,'user');const wait=bubble('Thinking…','bot');const send=form.querySelector('button');send.disabled=true;
 try{const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Chat unavailable');wait.textContent=d.reply||'Please try again.'}
 catch(err){wait.textContent='Sorry, chat is unavailable right now. Please contact limited.softcore@gmail.com.'}
 finally{send.disabled=false;messages.scrollTop=messages.scrollHeight}
 });
})();
