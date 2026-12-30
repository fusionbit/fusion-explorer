import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Switch } from "../ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { useCallbackStore, CallbackConfig, ParameterMapping, S3ObjectProperty, S3_PROPERTY_LABELS, AVAILABLE_PROPERTIES } from "../../store/callbackStore";
import { Plus, Trash2, Settings, Webhook, AlertCircle } from "lucide-react";

interface CallbackSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH'] as const;

export function CallbackSettingsDialog({ open, onOpenChange }: CallbackSettingsDialogProps) {
  const { config, loadConfig, saveConfig, isLoading } = useCallbackStore();
  const [localConfig, setLocalConfig] = useState<CallbackConfig>(config);
  const [activeTab, setActiveTab] = useState("general");
  const [error, setError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    if (open) {
      loadConfig();
    }
  }, [open, loadConfig]);

  useEffect(() => {
    setLocalConfig(config);
  }, [config]);

  const handleSave = async () => {
    setError(null);
    setSaveSuccess(false);
    
    try {
      if (localConfig.enabled && !localConfig.url.trim()) {
        setError("Callback URL is required when enabled");
        return;
      }

      await saveConfig(localConfig);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const addParameterMapping = () => {
    setLocalConfig(prev => ({
      ...prev,
      parameter_mappings: [
        ...prev.parameter_mappings,
        { parameter_name: '', source: 'key', custom_value: '' }
      ]
    }));
  };

  const removeParameterMapping = (index: number) => {
    setLocalConfig(prev => ({
      ...prev,
      parameter_mappings: prev.parameter_mappings.filter((_, i) => i !== index)
    }));
  };

  const updateParameterMapping = (index: number, field: keyof ParameterMapping, value: string) => {
    setLocalConfig(prev => ({
      ...prev,
      parameter_mappings: prev.parameter_mappings.map((mapping, i) => 
        i === index ? { ...mapping, [field]: value } : mapping
      )
    }));
  };

  const addHeader = () => {
    setLocalConfig(prev => ({
      ...prev,
      headers: { ...prev.headers, '': '' }
    }));
  };

  const removeHeader = (key: string) => {
    setLocalConfig(prev => {
      const newHeaders = { ...prev.headers };
      delete newHeaders[key];
      return { ...prev, headers: newHeaders };
    });
  };

  const updateHeader = (oldKey: string, newKey: string, value: string) => {
    setLocalConfig(prev => {
      const newHeaders = { ...prev.headers };
      if (oldKey !== newKey) {
        delete newHeaders[oldKey];
      }
      newHeaders[newKey] = value;
      return { ...prev, headers: newHeaders };
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Webhook className="w-5 h-5" />
            Upload Callback Settings
          </DialogTitle>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="parameters">Parameters</TabsTrigger>
            <TabsTrigger value="headers">Headers</TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="space-y-4 mt-4">
            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
              <div>
                <Label className="font-medium">Enable Callback</Label>
                <p className="text-sm text-gray-500">Call API after each successful upload</p>
              </div>
              <Switch
                checked={localConfig.enabled}
                onCheckedChange={(checked) => 
                  setLocalConfig(prev => ({ ...prev, enabled: checked }))
                }
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="callbackUrl">Callback URL</Label>
              <Input
                id="callbackUrl"
                value={localConfig.url}
                onChange={(e) => setLocalConfig(prev => ({ ...prev, url: e.target.value }))}
                placeholder="https://api.example.com/upload-complete"
                disabled={!localConfig.enabled}
              />
            </div>

            <div className="space-y-2">
              <Label>HTTP Method</Label>
              <Select
                value={localConfig.method}
                onValueChange={(value) => setLocalConfig(prev => ({ 
                  ...prev, 
                  method: value as CallbackConfig['method']
                }))}
                disabled={!localConfig.enabled}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HTTP_METHODS.map(method => (
                    <SelectItem key={method} value={method}>{method}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="timeout">Timeout (seconds)</Label>
                <Input
                  id="timeout"
                  type="number"
                  min={5}
                  max={300}
                  value={localConfig.timeout_seconds}
                  onChange={(e) => setLocalConfig(prev => ({ 
                    ...prev, 
                    timeout_seconds: parseInt(e.target.value) || 30 
                  }))}
                  disabled={!localConfig.enabled}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="retries">Retry Count</Label>
                <Input
                  id="retries"
                  type="number"
                  min={0}
                  max={5}
                  value={localConfig.retry_count}
                  onChange={(e) => setLocalConfig(prev => ({ 
                    ...prev, 
                    retry_count: parseInt(e.target.value) || 0 
                  }))}
                  disabled={!localConfig.enabled}
                />
              </div>
            </div>
          </TabsContent>

          <TabsContent value="parameters" className="space-y-4 mt-4">
            <div className="flex items-center justify-between">
              <div>
                <Label className="font-medium">Parameter Mappings</Label>
                <p className="text-sm text-gray-500">Map storage object properties to API parameters</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addParameterMapping}
                disabled={!localConfig.enabled}
              >
                <Plus className="w-4 h-4 mr-1" />
                Add Mapping
              </Button>
            </div>

            <div className="space-y-3">
              {localConfig.parameter_mappings.map((mapping, index) => (
                <div key={index} className="flex gap-2 items-start p-3 bg-gray-50 rounded-lg">
                  <div className="flex-1 space-y-2">
                    <Input
                      placeholder="Parameter name (e.g., title, s3_key)"
                      value={mapping.parameter_name}
                      onChange={(e) => updateParameterMapping(index, 'parameter_name', e.target.value)}
                      disabled={!localConfig.enabled}
                    />
                    <Select
                      value={mapping.source}
                      onValueChange={(value) => updateParameterMapping(index, 'source', value as S3ObjectProperty)}
                      disabled={!localConfig.enabled}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select object property" />
                      </SelectTrigger>
                      <SelectContent>
                        {AVAILABLE_PROPERTIES.map(prop => (
                          <SelectItem key={prop} value={prop}>
                            {S3_PROPERTY_LABELS[prop]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      placeholder="Custom value (optional - overrides object property)"
                      value={mapping.custom_value || ''}
                      onChange={(e) => updateParameterMapping(index, 'custom_value', e.target.value)}
                      disabled={!localConfig.enabled}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeParameterMapping(index)}
                    disabled={!localConfig.enabled}
                  >
                    <Trash2 className="w-4 h-4 text-red-500" />
                  </Button>
                </div>
              ))}
              {localConfig.parameter_mappings.length === 0 && (
                <div className="text-center py-8 text-gray-500 bg-gray-50 rounded-lg">
                  No parameter mappings configured
                </div>
              )}
            </div>

            <div className="mt-4 p-3 bg-blue-50 rounded-lg">
              <h4 className="text-sm font-medium text-blue-900 mb-2 flex items-center gap-2">
                <AlertCircle className="w-4 h-4" />
                Available Object Properties
              </h4>
              <div className="grid grid-cols-2 gap-2 text-xs text-blue-800">
                {Object.entries(S3_PROPERTY_LABELS).map(([key, label]) => (
                  <div key={key}>{label}</div>
                ))}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="headers" className="space-y-4 mt-4">
            <div className="flex items-center justify-between">
              <div>
                <Label className="font-medium">Custom Headers</Label>
                <p className="text-sm text-gray-500">Add custom HTTP headers to callback requests</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addHeader}
                disabled={!localConfig.enabled}
              >
                <Plus className="w-4 h-4 mr-1" />
                Add Header
              </Button>
            </div>

            <div className="space-y-3">
              {Object.entries(localConfig.headers).map(([key, value]) => (
                <div key={key} className="flex gap-2 items-center">
                  <Input
                    placeholder="Header name"
                    value={key}
                    onChange={(e) => updateHeader(key, e.target.value, value)}
                    disabled={!localConfig.enabled}
                    className="flex-1"
                  />
                  <Input
                    placeholder="Header value"
                    value={value}
                    onChange={(e) => updateHeader(key, key, e.target.value)}
                    disabled={!localConfig.enabled}
                    className="flex-1"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeHeader(key)}
                    disabled={!localConfig.enabled}
                  >
                    <Trash2 className="w-4 h-4 text-red-500" />
                  </Button>
                </div>
              ))}
              {Object.keys(localConfig.headers).length === 0 && (
                <div className="text-center py-8 text-gray-500 bg-gray-50 rounded-lg">
                  No custom headers configured
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>

        {error && (
          <div className="text-sm text-red-500 bg-red-50 p-2 rounded border border-red-100 mt-4">
            {error}
          </div>
        )}

        {saveSuccess && (
          <div className="text-sm text-green-600 bg-green-50 p-2 rounded border border-green-100 mt-4">
            Settings saved successfully!
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button 
            onClick={handleSave} 
            disabled={isLoading}
            className="flex items-center gap-2"
          >
            <Settings className="w-4 h-4" />
            {isLoading ? "Saving..." : "Save Settings"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
