-- Remove the obsolete step-build catalog/template rows seeded by the initial
-- builtin-template migration. The step-build child-flow feature no longer exists.

DELETE FROM hook_deliveries
WHERE hook_id IN (SELECT id FROM hooks WHERE template_id = 'tpl_step_build');
DELETE FROM hooks WHERE template_id = 'tpl_step_build';
DELETE FROM flow_template_edges WHERE template_id = 'tpl_step_build';
DELETE FROM flow_template_nodes
WHERE template_id = 'tpl_step_build' OR node_template_id = 'nt_step_build';
DELETE FROM flow_templates WHERE id = 'tpl_step_build';
DELETE FROM node_templates WHERE id = 'nt_step_build';
