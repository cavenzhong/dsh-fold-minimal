    var React = require('react');
    var h = React.createElement;
    /**
     * react-dom 来自宿主基座，只用 createPortal：新版折叠「更多」挂到 body，
     * 旧版二级区挂到侧栏容器。取不到时「更多」留在原位、二级区不挂载。
     */
    var ReactDOM = null;
    try {
      ReactDOM = require('react-dom');
    } catch (error) {
      ReactDOM = null;
    }
