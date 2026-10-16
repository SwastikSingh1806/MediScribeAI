import os
import yaml
import importlib
import logging
from typing import Dict, Any, List, Tuple, Optional
from app.ensemble.base import BaseExtractor

logger = logging.getLogger("mediscribe.ensemble.registry")

DEFAULT_CONFIG_PATH = os.path.join(os.path.dirname(__file__), "config.yaml")


class ExtractorRegistry:
    """
    Registry for managing clinical extraction algorithms.
    Loads extractors dynamically from YAML config, enabling hot-swapping,
    weight updates, and per-algorithm timeouts without modifying application code.
    """
    def __init__(self, config_path: Optional[str] = None):
        self.config_path = config_path or DEFAULT_CONFIG_PATH
        self._extractors: Dict[str, BaseExtractor] = {}
        self._timeouts: Dict[str, float] = {}
        self._enabled: Dict[str, bool] = {}
        self._raw_config: Dict[str, Any] = {}
        self.load_config()

    def load_config(self, path: Optional[str] = None):
        cfg_file = path or self.config_path
        if not os.path.exists(cfg_file):
            logger.warning(f"Ensemble config file not found at {cfg_file}, using defaults.")
            return

        with open(cfg_file, "r", encoding="utf-8") as f:
            self._raw_config = yaml.safe_load(f) or {}

        extractors_cfg = self._raw_config.get("extractors", {})
        for name, item in extractors_cfg.items():
            enabled = item.get("enabled", True)
            weight = float(item.get("weight", 1.0))
            timeout = float(item.get("timeout_seconds", 2.0))
            class_path = item.get("class_path")

            self._enabled[name] = enabled
            self._timeouts[name] = timeout

            # Instantiate if class_path is provided
            if class_path and enabled:
                try:
                    module_name, class_name = class_path.rsplit(".", 1)
                    mod = importlib.import_module(module_name)
                    cls = getattr(mod, class_name)
                    instance = cls(weight=weight)
                    self._extractors[name] = instance
                    logger.info(f"Loaded ensemble extractor '{name}' from {class_path} (weight={weight}, timeout={timeout}s)")
                except Exception as e:
                    logger.warning(f"Failed to instantiate extractor '{name}' ({class_path}): {e}")

    def register(
        self,
        name: str,
        extractor: BaseExtractor,
        timeout_seconds: float = 2.0,
        enabled: bool = True
    ):
        """Explicitly register an extractor instance in code."""
        self._extractors[name] = extractor
        self._timeouts[name] = timeout_seconds
        self._enabled[name] = enabled

    def get(self, name: str) -> Optional[BaseExtractor]:
        return self._extractors.get(name)

    def get_timeout(self, name: str) -> float:
        return self._timeouts.get(name, 2.0)

    def is_enabled(self, name: str) -> bool:
        return self._enabled.get(name, False)

    def get_enabled_extractors(self) -> List[Tuple[BaseExtractor, float]]:
        """Returns list of active (extractor_instance, timeout_seconds)."""
        active = []
        for name, ext in self._extractors.items():
            if self._enabled.get(name, False):
                active.append((ext, self._timeouts.get(name, 2.0)))
        return active

    def get_config(self) -> Dict[str, Any]:
        return self._raw_config


# Global singleton registry instance
_registry_instance: Optional[ExtractorRegistry] = None


def get_extractor_registry() -> ExtractorRegistry:
    global _registry_instance
    if _registry_instance is None:
        _registry_instance = ExtractorRegistry()
    return _registry_instance


get_global_registry = get_extractor_registry
