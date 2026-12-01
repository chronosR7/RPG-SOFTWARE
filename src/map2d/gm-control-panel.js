const TIME_LABELS = { day: 'Dia', dusk: 'Entardecer', night: 'Noite', blackout: 'Escuridão total' };

export class GMControlPanel {
  constructor({ root, viewport, engine, sendCommand, toast, audio, onAudioEnabled, onToolChange }) {
    this.root = root;
    this.viewport = viewport;
    this.engine = engine;
    this.sendCommand = sendCommand;
    this.toast = toast;
    this.audio = audio;
    this.onAudioEnabled = onAudioEnabled;
    this.onToolChange = onToolChange;
    this.tool = 'none';
    this.state = {};
    this.templateElement = 'fire';
    this.templateShape = 'circle';
    this.templateSize = 4;
    this.lightRadius = 5;
    this.lightColor = '#ffc66e';
    this.lightKind = 'torch';
    this.#bind();
  }

  #bind() {
    $('#gmHudToggle', this.root).addEventListener('click', (event) => {
      const open = this.root.classList.toggle('collapsed');
      event.currentTarget.setAttribute('aria-expanded', String(!open));
      event.currentTarget.textContent = open ? 'Abrir painel' : 'Recolher painel';
    });
    this.root.querySelectorAll('[data-map-time]').forEach((button) => button.addEventListener('click', () => {
      this.sendCommand({ action: 'set-time', timeOfDay: button.dataset.mapTime });
    }));
    this.root.querySelectorAll('[data-map-weather]').forEach((button) => button.addEventListener('click', () => {
      const weather = this.state.weather === button.dataset.mapWeather ? 'none' : button.dataset.mapWeather;
      this.sendCommand({ action: 'set-weather', weather, intensity: Number($('#weatherIntensity', this.root).value) / 100 });
    }));
    this.root.querySelectorAll('[data-map-tool]').forEach((button) => button.addEventListener('click', () => {
      const tool = this.tool === button.dataset.mapTool ? 'none' : button.dataset.mapTool;
      this.setTool(tool);
    }));
    this.root.querySelectorAll('[data-map-action]').forEach((button) => button.addEventListener('click', () => {
      const action = button.dataset.mapAction;
      if (action === 'restore' && window.confirm('Restaurar o cenário e remover os efeitos desta cena?')) {
        this.setTool('none');
        this.sendCommand({ action: 'restore' });
      } else if (action === 'clear-visibility') this.sendCommand({ action });
      else if (action === 'ambience') this.sendCommand({ action, enabled: !this.state.ambience });
    }));
    $('#fogToggle', this.root).addEventListener('change', (event) => this.sendCommand({ action: 'set-fog', enabled: event.currentTarget.checked }));
    $('#gridToggle', this.root).addEventListener('change', (event) => this.sendCommand({ action: 'set-grid', enabled: event.currentTarget.checked }));
    $('#monsterVisibility', this.root).addEventListener('change', (event) => this.sendCommand({ action: 'set-hide-monsters', enabled: event.currentTarget.checked }));
    $('#weatherIntensity', this.root).addEventListener('input', (event) => {
      this.root.querySelector('[data-output="weather"]').value = `${event.currentTarget.value}%`;
      if (this.state.weather !== 'none') this.sendCommand({ action: 'set-weather', weather: this.state.weather, intensity: Number(event.currentTarget.value) / 100 });
    });
    $('#windSpeed', this.root).addEventListener('input', (event) => {
      const percent = Number(event.currentTarget.value);
      this.root.querySelector('[data-output="wind"]').value = percent < 45 ? 'Leste' : percent > 55 ? 'Oeste' : 'Calmo';
      this.sendCommand({ action: 'set-wind', wind: percent / 100 - .5 });
    });
    $('#lightRadius', this.root).addEventListener('input', (event) => {
      this.lightRadius = Number(event.currentTarget.value);
      this.root.querySelector('[data-output="light"]').value = `${this.lightRadius} casas`;
    });
    $('#lightColor', this.root).addEventListener('input', (event) => { this.lightColor = event.currentTarget.value; });
    $('#lightKind', this.root).addEventListener('change', (event) => { this.lightKind = event.currentTarget.value; });
    $('#templateShape', this.root).addEventListener('change', (event) => { this.templateShape = event.currentTarget.value; });
    $('#templateElement', this.root).addEventListener('change', (event) => { this.templateElement = event.currentTarget.value; });
    $('#templateSize', this.root).addEventListener('input', (event) => {
      this.templateSize = Number(event.currentTarget.value);
      this.root.querySelector('[data-output="template"]').value = `${this.templateSize} casas · ${this.templateSize * 5} ft`;
    });
    $('#audioEnable', this.root).addEventListener('click', async (event) => {
      try {
        await this.audio.enable();
        this.onAudioEnabled?.();
        event.currentTarget.classList.add('active');
        event.currentTarget.textContent = 'Áudio ativo';
        this.audio.setScene(this.state);
      } catch { this.toast('Áudio indisponível neste navegador'); }
    });
    for (const [id, volume] of [['volumeMaster', 'master'], ['volumeAmbience', 'ambience'], ['volumeSfx', 'effects']]) {
      $(`#${id}`, this.root).addEventListener('input', (event) => this.audio.setVolumes({ [volume]: Number(event.currentTarget.value) / 100 }));
    }
    $('#clearTemplates', this.root).addEventListener('click', () => this.sendCommand({ action: 'clear-templates' }));
  }

  setTool(tool) {
    this.tool = tool;
    this.onToolChange?.(tool);
    this.engine.setTool(tool);
    this.root.querySelectorAll('[data-map-tool]').forEach((button) => button.classList.toggle('active', button.dataset.mapTool === tool));
    this.viewport.dataset.tool = tool;
    const label = {
      none: 'Mapa livre · arraste para mover', pan: 'Mover mapa', fire: 'Clique nos focos de fogo',
      destroy: 'Clique para marcar destruição', erase: 'Clique em uma marca para reparar',
      reveal: 'Pinte para revelar áreas aos jogadores', hide: 'Pinte para ocultar áreas',
      light: 'Clique para posicionar uma luz', monster: 'Clique para criar um monstro', ping: 'Clique para sinalizar a mesa',
      template: 'Arraste para desenhar a área de magia',
    }[tool] || 'Ferramenta ativa';
    $('#mapToolHint').textContent = label;
  }

  setState(state) {
    this.state = state;
    this.root.querySelectorAll('[data-map-time]').forEach((button) => button.classList.toggle('active', button.dataset.mapTime === (state.timeOfDay || 'day')));
    this.root.querySelectorAll('[data-map-weather]').forEach((button) => button.classList.toggle('active', button.dataset.mapWeather === state.weather && state.weather !== 'none'));
    $('#fogToggle', this.root).checked = Boolean(state.fog);
    $('#gridToggle', this.root).checked = state.grid !== false;
    $('#monsterVisibility', this.root).checked = state.hideMonsters !== false;
    $('#weatherIntensity', this.root).value = Math.round((state.weatherIntensity ?? .55) * 100);
    $('#windSpeed', this.root).value = Math.round(((state.wind ?? .12) + .5) * 100);
    this.root.querySelector('[data-output="wind"]').value = (state.wind ?? .12) > .05 ? 'Oeste' : (state.wind ?? .12) < -.05 ? 'Leste' : 'Calmo';
    this.root.querySelector('[data-map-action="ambience"]')?.classList.toggle('active', state.ambience !== false);
  }

  valuesForTool(point, end = point) {
    if (this.tool === 'light') return { action: 'add-light', x: point.x, y: point.y, radius: this.lightRadius, color: this.lightColor, kind: this.lightKind };
    if (this.tool === 'monster') return { action: 'add-monster', x: point.x, y: point.y, label: 'Cultista' };
    if (this.tool === 'template') return { action: 'add-template', shape: this.templateShape, element: this.templateElement, size: this.templateSize, x: point.x, y: point.y, end: { x: end.x, y: end.y } };
    if (this.tool === 'destroy') return { action: 'add-effect', kind: 'rubble', x: point.x, y: point.y };
    if (this.tool === 'scorch') return { action: 'add-effect', kind: 'scorch', x: point.x, y: point.y };
    if (this.tool === 'magic') return { action: 'add-effect', kind: 'magic', element: this.templateElement, x: point.x, y: point.y };
    if (this.tool === 'puddle') return { action: 'add-effect', kind: 'puddle', x: point.x, y: point.y };
    return null;
  }
}

function $(selector, root) { return root.querySelector(selector); }
