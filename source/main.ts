import { mount } from 'svelte';
import App from './App.svelte';

const legal = document.getElementById('legal') as HTMLDialogElement;
document.getElementById('closeLegal')!.onclick = () => legal.close();
mount(App, { target: document.body });
document.getElementById('starting')?.remove();
