export function showLogin(container,{onLogin,locked=false,errorMessage=''}={}) {
  const form=document.createElement('form');
  form.className='production-login article-properties';
  const heading=document.createElement('h1');
  heading.textContent='Admin sign in';
  const text=document.createElement('p');
  text.className='muted';
  text.textContent='Authorized personnel only. Use a GitHub fine-grained access token.';
  const input=document.createElement('input');
  input.type='password';
  input.autocomplete='current-password';
  input.required=true;
  input.spellcheck=false;
  const label=document.createElement('label');
  label.textContent='Access Token';
  label.append(input);
  const name=document.createElement('input');
  name.type='text';
  name.autocomplete='username';
  name.value='Delta S Research Admin';
  name.hidden=true;
  const reveal=document.createElement('button');
  reveal.type='button';
  reveal.textContent='Show Token';
  reveal.setAttribute('aria-pressed','false');
  reveal.addEventListener('click',()=>{
    const visible=input.type==='text';
    input.type=visible?'password':'text';
    reveal.textContent=visible?'Show Token':'Hide Token';
    reveal.setAttribute('aria-pressed',String(!visible));
  });
  const submit=document.createElement('button');
  submit.type='submit';
  submit.className='primary';
  submit.textContent='Sign In';
  input.disabled=reveal.disabled=submit.disabled=locked;
  const status=document.createElement('p');
  status.className='error';
  status.setAttribute('role','status');
  status.textContent=errorMessage || (locked?'Production authentication is locked pending Owner verification.':'');
  const controls=document.createElement('div');
  controls.className='actions';
  controls.append(reveal,submit);
  form.append(heading,text,name,label,controls,status);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(locked || submit.disabled) return;
    const value=input.value;
    input.value='';
    input.type='password';
    reveal.textContent='Show Token';
    reveal.setAttribute('aria-pressed','false');
    input.disabled=reveal.disabled=submit.disabled=true;
    status.textContent='';
    submit.textContent='Signing in…';
    try {await onLogin(value);}
    catch(error) {status.textContent=error.message;input.disabled=reveal.disabled=submit.disabled=false;input.focus();}
    finally {submit.textContent='Sign In';}
  });
  container.replaceChildren(form);
}
